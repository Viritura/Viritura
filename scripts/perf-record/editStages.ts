import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";

/** Per-edit stages in ms; see "Stage boundaries" in docs/spec/performance-records. */
export interface EditStages {
  total: number;
  input: number;
  engine: number;
  encode: number;
  finalize: number;
  firstPaint: number;
  repaints: number;
  unmarked: number;
}

export const STAGE_NAMES: [Exclude<keyof EditStages, "total">, string][] = [
  ["input", "Input and patch build"],
  ["engine", "Layout engine (WASM)"],
  ["encode", "Encode and return"],
  ["finalize", "Main-thread finalize"],
  ["firstPaint", "First paint"],
  ["repaints", "Extra repaints"],
  ["unmarked", "Unmarked"],
];

export const EDIT_SCENARIOS = [
  ["horizon-pitch", "H pitch"],
  ["horizon-articulation", "H articulation"],
  ["horizon-insertion", "H insertion"],
  ["horizon-deletion", "H deletion"],
  ["page-pitch", "P pitch"],
  ["page-articulation", "P articulation"],
  ["page-insertion", "P insertion"],
  ["page-deletion", "P deletion"],
] as const;

export type EditScenario = (typeof EDIT_SCENARIOS)[number][0];

interface Entry {
  name: string;
  start: number;
  duration: number;
}

export interface EditSample {
  entries: Entry[];
  log: Entry[];
  timings?: { outer?: Record<string, number | string> } | null;
  idle?: { end: number; quietMs: number };
}

const end = (entry: Entry): number => entry.start + entry.duration;
const byStart = (left: Entry, right: Entry): number => left.start - right.start;

/** Total length of the union of `intervals` clipped to [lo, hi]. */
function unionLength(intervals: [number, number][], lo: number, hi: number): number {
  const clipped = intervals
    .map(([from, to]): [number, number] => [Math.max(from, lo), Math.min(to, hi)])
    .filter(([from, to]) => to > from)
    .sort((left, right) => left[0] - right[0]);
  let total = 0;
  let current: [number, number] | undefined;
  for (const [from, to] of clipped) {
    if (!current || from > current[1]) {
      if (current) total += current[1] - current[0];
      current = [from, to];
    } else current[1] = Math.max(current[1], to);
  }
  return current ? total + current[1] - current[0] : total;
}

/** End of the edit: the first `next-frame-after` mark at or after the edit's paint ends. */
function endPoint(sample: EditSample, editPaintEnd: number): number {
  const recorded = sample.entries.filter((entry) => entry.name === "viritura:next-frame-after").at(-1)!.start;
  if (recorded >= editPaintEnd) return recorded;
  return sample.log
    .filter((entry) => entry.name === "viritura:next-frame-after")
    .map((entry) => entry.start)
    .sort((left, right) => left - right)
    .find((time) => time >= editPaintEnd)!;
}

/**
 * Splits one edit at its worker round trip. The edit's paint is the first
 * `canvas-paint` after the last `worker-rpc`, which skips cursor repaints that
 * builds without layout marks recorded before the worker replied.
 */
function attribute(sample: EditSample): EditStages {
  const canvasPaints = sample.log.filter((entry) => entry.name === "viritura:canvas-paint");
  const rpcs = sample.log.filter((entry) => entry.name === "viritura:worker-rpc").sort(byStart);
  const lastRpcEnd = end(rpcs.at(-1)!);
  const editPaint = canvasPaints.filter((entry) => entry.start >= lastRpcEnd - 0.01).sort(byStart)[0]!;
  const total = endPoint(sample, end(editPaint));
  const paints = canvasPaints.filter((entry) => entry.start < total);
  const rpc = rpcs.filter((entry) => paints.some((paint) => paint.start >= end(entry) - 0.01)).at(-1)!;
  const after = paints.filter((entry) => entry.start >= end(rpc) - 0.01).sort(byStart);
  const first = after[0]!;
  const repaints = unionLength(
    after.slice(1).map((entry): [number, number] => [entry.start, end(entry)]),
    end(first),
    total,
  );
  const engine = Object.values(sample.timings?.outer ?? {}).reduce<number>((sum, value) => sum + (+value || 0), 0);
  return {
    total,
    input: rpc.start,
    engine,
    encode: Math.max(0, rpc.duration - engine),
    finalize: first.start - end(rpc),
    firstPaint: first.duration,
    repaints,
    unmarked: total - end(first) - repaints,
  };
}

export function median(values: number[]): number {
  const sorted = [...values].sort((left, right) => left - right);
  const middle = (sorted.length - 1) / 2;
  return (sorted[Math.floor(middle)]! + sorted[Math.ceil(middle)]!) / 2;
}

export function p95(values: number[]): number {
  const sorted = [...values].sort((left, right) => left - right);
  return sorted[Math.ceil(0.95 * sorted.length) - 1]!;
}

/** Stage values for every sample of each edit scenario found in `<root>/edits`. */
export function loadEditSamples(root: string): Map<EditScenario, EditSample[]> {
  const dir = path.join(root, "edits");
  const result = new Map<EditScenario, EditSample[]>();
  if (!existsSync(dir)) return result;
  const files = new Set(readdirSync(dir));
  for (const [scenario] of EDIT_SCENARIOS) {
    if (!files.has(`${scenario}.json`)) continue;
    const samples = JSON.parse(readFileSync(path.join(dir, `${scenario}.json`), "utf8")) as EditSample[];
    result.set(scenario, samples);
  }

  return result;
}

export function loadEditStages(root: string): Map<EditScenario, EditStages[]> {
  return new Map([...loadEditSamples(root)].map(([scenario, samples]) => [scenario, samples.map(attribute)]));
}

/**
 * Samples whose page lost focus or visibility while the edit was measured.
 * Background or occluded windows throttle frames and idle callbacks, so their
 * timings describe the host, not the editor.
 */
export function disturbedSamples(root: string): [EditScenario, number[]][] {
  return [...loadEditSamples(root)]
    .map(([scenario, samples]): [EditScenario, number[]] => [
      scenario,
      samples.flatMap((sample, index) => (sample.log.some((entry) => entry.name.startsWith("page:")) ? [index] : [])),
    ])
    .filter(([, indices]) => indices.length > 0);
}

/** Median of each stage, rounded to 0.1 ms. */
export function stageMedians(samples: EditStages[]): EditStages {
  const pick = (key: keyof EditStages): number => +median(samples.map((sample) => sample[key])).toFixed(1);
  return {
    total: pick("total"),
    input: pick("input"),
    engine: pick("engine"),
    encode: pick("encode"),
    finalize: pick("finalize"),
    firstPaint: pick("firstPaint"),
    repaints: pick("repaints"),
    unmarked: pick("unmarked"),
  };
}

/** Whole ms from 10 ms up, otherwise one decimal. */
export function formatMs(value: number): string {
  if (value === 0) return "0";
  return value >= 10 ? Math.round(value).toString() : value.toFixed(1);
}
