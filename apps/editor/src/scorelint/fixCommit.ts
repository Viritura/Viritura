import { applyPatchesToScore, type PartMeasure, type Score, type ScorePatch } from "@viritura/core";
import { parseMnx } from "@viritura/format";
import type { FixProposal, PatchOperation } from "./proposals";

export interface FixCommit {
  proposed: Score;
  patches: ScorePatch[];
  affectedMeasures: { start: number; end: number };
}

type Json = Record<string, unknown>;

const MEASURE_PATH = /^\/parts\/(0|[1-9]\d*)\/measures\/(0|[1-9]\d*)(\/.+)$/;

function isRecord(value: unknown): value is Json {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function tokens(pointer: string): string[] {
  return pointer
    .slice(1)
    .split("/")
    .map((token) => token.replaceAll("~1", "/").replaceAll("~0", "~"));
}

function arrayIndex(token: string, length: number, append: boolean): number {
  if (append && token === "-") return length;
  if (!/^(0|[1-9]\d*)$/.test(token)) throw new Error(`Invalid array index "${token}".`);
  const index = Number(token);
  if (index > length || (!append && index === length)) throw new Error(`Array index ${index} is out of range.`);
  return index;
}

/** Apply one RFC 6902 add, remove, or replace operation in place. */
function applyOperation(root: unknown, op: PatchOperation, path: readonly string[]): void {
  let parent = root;
  for (const token of path.slice(0, -1)) {
    if (Array.isArray(parent)) parent = parent[arrayIndex(token, parent.length, false)];
    else if (isRecord(parent) && Object.hasOwn(parent, token)) parent = parent[token];
    else throw new Error(`Path ${op.path} does not exist in the analyzed score.`);
  }
  const key = path.at(-1)!;
  if (Array.isArray(parent)) {
    const index = arrayIndex(key, parent.length, op.op === "add");
    if (op.op === "add") parent.splice(index, 0, structuredClone(op.value));
    else if (op.op === "remove") parent.splice(index, 1);
    else parent[index] = structuredClone(op.value);
    return;
  }
  if (!isRecord(parent)) throw new Error(`Path ${op.path} does not exist in the analyzed score.`);
  if (op.op !== "add" && !Object.hasOwn(parent, key)) throw new Error(`Path ${op.path} does not exist.`);
  if (op.op === "remove") delete parent[key];
  else parent[key] = structuredClone(op.value);
}

function same(left: unknown, right: unknown): boolean {
  return JSON.stringify(left) === JSON.stringify(right);
}

function measurePatches(
  partId: string,
  measureIndex: number,
  before: Json,
  after: Json,
  parsed: PartMeasure,
): ScorePatch[] {
  const keys = new Set([...Object.keys(before), ...Object.keys(after)]);
  const patches: ScorePatch[] = [];
  for (const key of keys) {
    if (same(before[key], after[key])) continue;
    if (key === "beams") {
      patches.push({
        kind: "setPartMeasureField",
        measurePath: { partId, measureIndex },
        update: { field: "beams", value: parsed.beams },
      });
      continue;
    }
    const oldSequences = before[key];
    const newSequences = after[key];
    if (
      key !== "sequences" ||
      !Array.isArray(oldSequences) ||
      !Array.isArray(newSequences) ||
      oldSequences.length !== newSequences.length
    ) {
      throw new Error(`This fix changes measure ${key}, which Viritura cannot apply as a measure edit yet.`);
    }
    newSequences.forEach((sequence: unknown, voice) => {
      const previous: unknown = oldSequences[voice];
      if (same(previous, sequence)) return;
      if (
        !isRecord(previous) ||
        !isRecord(sequence) ||
        !same({ ...previous, content: 0 }, { ...sequence, content: 0 })
      ) {
        throw new Error("This fix changes voice settings, which Viritura cannot apply as a measure edit yet.");
      }
      patches.push({
        kind: "setSequenceContent",
        sequencePath: { partId, measureIndex, voice },
        content: parsed.sequences[voice]!.content,
      });
    });
  }
  return patches;
}

/**
 * Turn Scorelint MNX patches against the analyzed snapshot into one Viritura
 * edit that replaces only the touched measures. The patched parts are parsed
 * with every global measure so schema validation and cross-measure references
 * are checked before anything is committed.
 */
export function buildFixCommit(score: Score, wire: unknown, proposals: readonly FixProposal[]): FixCommit {
  if (!isRecord(wire) || !Array.isArray(wire.parts)) throw new Error("The analyzed score is unavailable.");
  const wireParts = wire.parts as unknown[];
  const touched = new Map<number, Set<number>>();
  const operations = proposals.flatMap(({ patch }) =>
    patch.map((op) => {
      const match = MEASURE_PATH.exec(op.path);
      if (!match) throw new Error(`Fix changes ${op.path}, outside a part measure.`);
      const partIndex = Number(match[1]);
      const measureIndex = Number(match[2]);
      if (!touched.has(partIndex)) touched.set(partIndex, new Set());
      touched.get(partIndex)!.add(measureIndex);
      return { op, partIndex, measureIndex, rest: tokens(match[3]!) };
    }),
  );
  if (!operations.length) throw new Error("There is nothing to apply.");

  const partOrder = [...touched.keys()].toSorted((a, b) => a - b);
  const parts = partOrder.map((partIndex) => {
    const part = wireParts[partIndex];
    if (!isRecord(part) || !Array.isArray(part.measures)) throw new Error(`Part ${partIndex + 1} is unavailable.`);
    const measures = touched.get(partIndex)!;
    return {
      ...part,
      measures: part.measures.map((measure: unknown, index) =>
        measures.has(index) ? structuredClone(measure) : measure,
      ),
    };
  });
  for (const { op, partIndex, measureIndex, rest } of operations) {
    const measure: unknown = parts[partOrder.indexOf(partIndex)]!.measures[measureIndex];
    if (measure === undefined) throw new Error(`Measure ${measureIndex + 1} is unavailable.`);
    applyOperation(measure, op, rest);
  }
  const { layouts: _layouts, scores: _scores, ...document } = wire;
  const parsed = parseMnx({ ...document, parts });

  const patches: ScorePatch[] = [];
  let start = Infinity;
  let end = -Infinity;
  partOrder.forEach((partIndex, position) => {
    const partId = score.parts[partIndex]?.id;
    const parsedPart = parsed.parts[position];
    if (!partId || !parsedPart) throw new Error(`Part ${partIndex + 1} is unavailable.`);
    for (const measureIndex of touched.get(partIndex)!) {
      start = Math.min(start, measureIndex);
      end = Math.max(end, measureIndex);
      const before = (wireParts[partIndex] as { measures: Json[] }).measures[measureIndex]!;
      const after = parts[position]!.measures[measureIndex] as Json;
      patches.push(...measurePatches(partId, measureIndex, before, after, parsedPart.measures[measureIndex]!));
    }
  });
  if (!patches.length) throw new Error("These fixes do not change the score.");
  return { proposed: applyPatchesToScore(score, patches), patches, affectedMeasures: { start, end } };
}
