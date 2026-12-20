import { applyPatchesToScore, resolveScorePageSetup, type Score, type ScorePatch } from "@viritura/core";
import { serializeMnx } from "@viritura/format";
import type { ExcerptSpacing } from "../../diff/excerptSpacing";
import { alignMeasures, stableStringify, type AlignmentEntry } from "../../diff/measureAlign";
import { sliceSnapshot } from "../../score/excerpt";
import { pageLayoutParameters } from "../ScoreCanvas/computeDisplayList";
import { PX_PER_MM } from "../ScoreCanvas/constants";

const MEASURES_PER_EXCERPT = 6;
const MAX_ALIGNMENT_CELLS = 1_000_000;

export type ReviewChange =
  | { readonly current: Score; readonly proposed: Score; readonly patches?: never }
  | { readonly current: Score; readonly patches: readonly ScorePatch[]; readonly proposed?: never };

type Range = readonly [start: number, end: number];
interface ReviewRange {
  readonly before: Range | undefined;
  readonly after: Range | undefined;
}

function measureContent(score: Score, index: number) {
  return [score.global.measures[index], ...score.parts.map((part) => part.measures[index])];
}

function equal(before: unknown, after: unknown): boolean {
  return before === after || stableStringify(before) === stableStringify(after);
}

function sameMeasure(before: Score, after: Score, i: number, j: number): boolean {
  return (
    before.parts.length === after.parts.length &&
    equal(before.global.measures[i], after.global.measures[j]) &&
    before.parts.every((part, p) => equal(part.measures[i], after.parts[p]?.measures[j]))
  );
}

function alignChangedSpan(before: Score, after: Score, start: number, a: number, b: number): AlignmentEntry[] {
  if ((a - start) * (b - start) <= MAX_ALIGNMENT_CELLS) {
    return alignMeasures(
      Array.from({ length: a - start }, (_, offset) => measureContent(before, start + offset)),
      Array.from({ length: b - start }, (_, offset) => measureContent(after, start + offset)),
    ).map(({ status, originalIndex, modifiedIndex }) => ({
      status,
      originalIndex: originalIndex === undefined ? undefined : start + originalIndex,
      modifiedIndex: modifiedIndex === undefined ? undefined : start + modifiedIndex,
    }));
  }
  // Keep the remaining comparison bounded even for a complete rewrite.
  return Array.from({ length: Math.max(a, b) - start }, (_, offset) => {
    const index = start + offset;
    if (index >= a) return { status: "inserted", modifiedIndex: index };
    if (index >= b) return { status: "deleted", originalIndex: index };
    return {
      status: sameMeasure(before, after, index, index) ? "matched" : "modified",
      originalIndex: index,
      modifiedIndex: index,
    };
  });
}

function alignScoreMeasures(before: Score, after: Score): AlignmentEntry[] {
  const a = before.global.measures.length;
  const b = after.global.measures.length;
  if (a === b) {
    return Array.from({ length: a }, (_, index) => ({
      status: sameMeasure(before, after, index, index) ? "matched" : "modified",
      originalIndex: index,
      modifiedIndex: index,
    }));
  }
  let start = 0;
  let endA = a;
  let endB = b;
  while (start < Math.min(a, b) && sameMeasure(before, after, start, start)) start++;
  while (endA > start && endB > start && sameMeasure(before, after, endA - 1, endB - 1)) {
    endA--;
    endB--;
  }
  return [
    ...Array.from({ length: start }, (_, index): AlignmentEntry => ({
      status: "matched",
      originalIndex: index,
      modifiedIndex: index,
    })),
    ...alignChangedSpan(before, after, start, endA, endB),
    ...Array.from({ length: a - endA }, (_, offset): AlignmentEntry => ({
      status: "matched",
      originalIndex: endA + offset,
      modifiedIndex: endB + offset,
    })),
  ];
}

function bounds(rows: readonly AlignmentEntry[], key: "originalIndex" | "modifiedIndex"): Range | undefined {
  const indexes = rows.flatMap((row) => row[key] ?? []);
  const first = indexes[0];
  const last = indexes.at(-1);
  return first === undefined || last === undefined ? undefined : [first, last];
}

function excerptRanges(rows: readonly AlignmentEntry[], scoreWide: boolean): ReviewRange[] {
  const ranges: ReviewRange[] = [];
  for (let index = 0; index < rows.length;) {
    if (!scoreWide && rows.length > MEASURES_PER_EXCERPT && rows[index]?.status === "matched") {
      index++;
      continue;
    }
    const excerpt = rows.slice(index, index + MEASURES_PER_EXCERPT);
    ranges.push({ before: bounds(excerpt, "originalIndex"), after: bounds(excerpt, "modifiedIndex") });
    index += excerpt.length;
  }
  return ranges;
}

function scoreContext({ parts, global, metadata: _metadata, ...score }: Score) {
  const { measures: _measures, ...globalContext } = global;
  return { ...score, global: globalContext, parts: parts.map(({ measures: _partMeasures, ...part }) => part) };
}

export function prepareReview(change: ReviewChange) {
  const before = change.current;
  const after =
    change.patches === undefined ? change.proposed : applyPatchesToScore(before, structuredClone(change.patches));
  const rows = alignScoreMeasures(before, after);
  const scoreWide = !equal(scoreContext(before), scoreContext(after));
  const metadataChanged = !equal(before.metadata, after.metadata);
  const changedMeasures = rows.filter((row) => row.status !== "matched").length;
  return { before, after, ranges: excerptRanges(rows, scoreWide), scoreWide, metadataChanged, changedMeasures };
}

export function serializeExcerpt(score: Score, range: Range | undefined): string {
  if (!range) return "";
  const [start, end] = range;
  const excerpt =
    start === 0 && end === score.global.measures.length - 1
      ? score
      : sliceSnapshot(
          score,
          score.parts.map((_, index) => index),
          start,
          end,
        );
  return JSON.stringify(serializeMnx(excerpt));
}

/**
 * Page layout for an excerpt of `score`, spaced as the editor's page view
 * spaces those measures. `referenceText` is the complete serialized score.
 */
export function excerptSpacing(score: Score, referenceText: string, measures: Range): ExcerptSpacing {
  const setup = resolveScorePageSetup(score, 0);
  const { sp, pageWidthPx, pageSetupJson } = pageLayoutParameters({ ...setup, continuousVertical: true }, "page");
  return {
    page: { spatium: sp, pageWidth: pageWidthPx, pageSetupJson },
    referenceText,
    measures,
    marginRight: setup.margins.right * PX_PER_MM,
  };
}

export function describeRange(range: Range | undefined): string {
  if (!range) return "None";
  const [start, end] = range;
  return start === end ? `Measure ${start + 1}` : `Measures ${start + 1}–${end + 1}`;
}
