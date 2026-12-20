import { applyPatchesToScore, resolveScorePageSetup, type Score, type ScorePatch } from "@viritura/core";
import { serializeMnx } from "@viritura/format";
import type { ExcerptSpacing } from "../../diff/excerptSpacing";
import { alignMeasures, stableStringify, type AlignmentEntry } from "../../diff/measureAlign";
import { sliceSnapshot } from "../../score/excerpt";
import { pageLayoutParameters } from "../ScoreCanvas/computeDisplayList";
import { PX_PER_MM } from "../ScoreCanvas/constants";

const MEASURES_PER_EXCERPT = 6;
/** Unchanged measures shown on each side of a changed region for orientation. */
const CONTEXT_MEASURES = 1;
/** Excerpt page margin in staff spaces: enough padding without wasting zoomed width. */
const EXCERPT_MARGIN_SP = 2;
const MAX_ALIGNMENT_CELLS = 1_000_000;
/** Ensembles with at least this many parts open each excerpt on just the parts that changed. */
const CROP_MIN_PARTS = 4;

export type ReviewChange =
  | { readonly current: Score; readonly proposed: Score; readonly patches?: never }
  | { readonly current: Score; readonly patches: readonly ScorePatch[]; readonly proposed?: never };

type Range = readonly [start: number, end: number];
interface ReviewRange {
  readonly before: Range | undefined;
  readonly after: Range | undefined;
  /** Unchanged measures included only for context, by score measure index. */
  readonly context: { readonly before: readonly number[]; readonly after: readonly number[] };
  /** Part indexes with changes, when the excerpt can be cropped to them; otherwise every part is shown. */
  readonly parts?: readonly number[];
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

/**
 * Parts whose measures change in `rows`, or undefined when the whole system
 * must stay visible: small ensembles, changed part lists, inserted or deleted
 * measures, and global changes such as time or key signatures.
 */
function changedParts(rows: readonly AlignmentEntry[], before: Score, after: Score): number[] | undefined {
  if (before.parts.length < CROP_MIN_PARTS || before.parts.length !== after.parts.length) return undefined;
  const parts = new Set<number>();
  for (const { status, originalIndex: i, modifiedIndex: j } of rows) {
    if (status === "matched") continue;
    if (i === undefined || j === undefined || !equal(before.global.measures[i], after.global.measures[j])) {
      return undefined;
    }
    before.parts.forEach((part, index) => {
      if (!equal(part.measures[i], after.parts[index]?.measures[j])) parts.add(index);
    });
  }
  return parts.size > 0 && parts.size < before.parts.length ? [...parts].sort((a, b) => a - b) : undefined;
}

function excerpt(rows: readonly AlignmentEntry[], before: Score, after: Score): ReviewRange {
  const context = rows.filter((row) => row.status === "matched");
  const parts = changedParts(rows, before, after);
  return {
    ...(parts ? { parts } : {}),
    before: bounds(rows, "originalIndex"),
    after: bounds(rows, "modifiedIndex"),
    context: {
      before: context.flatMap((row) => row.originalIndex ?? []),
      after: context.flatMap((row) => row.modifiedIndex ?? []),
    },
  };
}

/** Group changed rows that are close enough for their context measures to touch. */
function changedRegions(rows: readonly AlignmentEntry[]): Array<readonly [number, number]> {
  const regions: Array<[number, number]> = [];
  rows.forEach((row, index) => {
    if (row.status === "matched") return;
    const last = regions.at(-1);
    if (last && index - last[1] - 1 <= 2 * CONTEXT_MEASURES && index - last[0] < MEASURES_PER_EXCERPT) {
      last[1] = index;
    } else {
      regions.push([index, index]);
    }
  });
  return regions;
}

function excerptRanges(rows: readonly AlignmentEntry[], before: Score, after: Score, scoreWide: boolean) {
  if (scoreWide) {
    const ranges: ReviewRange[] = [];
    for (let index = 0; index < rows.length; index += MEASURES_PER_EXCERPT) {
      const { parts: _parts, ...range } = excerpt(rows.slice(index, index + MEASURES_PER_EXCERPT), before, after);
      ranges.push({ ...range, context: { before: [], after: [] } });
    }
    return ranges;
  }
  return changedRegions(rows).map(([start, end]) =>
    excerpt(rows.slice(Math.max(0, start - CONTEXT_MEASURES), end + CONTEXT_MEASURES + 1), before, after),
  );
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
  return {
    before,
    after,
    ranges: excerptRanges(rows, before, after, scoreWide),
    scoreWide,
    metadataChanged,
    changedMeasures,
  };
}

/** Drop the title, credits and copyright the engine draws as first-page header and footer around the music. */
function withoutPageHeader(score: Score): Score {
  if (!score.metadata) return score;
  const {
    title: _title,
    subtitle: _subtitle,
    composer: _composer,
    lyricist: _lyricist,
    arranger: _arranger,
    copyright: _copyright,
    ...metadata
  } = score.metadata;
  return { ...score, metadata };
}

/**
 * Serialize an excerpt of `score` without its page header; `parts` restricts
 * it to those part indexes (default: every part).
 */
export function serializeExcerpt(score: Score, range: Range | undefined, parts?: readonly number[]): string {
  if (!range) return "";
  const [start, end] = range;
  const excerpt =
    start === 0 && end === score.global.measures.length - 1 && !parts
      ? score
      : sliceSnapshot(score, parts ? [...parts] : score.parts.map((_, index) => index), start, end);
  return JSON.stringify(serializeMnx(withoutPageHeader(excerpt)));
}

/**
 * Page layout for an excerpt of `score`, spaced as the editor's page view
 * spaces those measures. `referenceText` is the complete serialized score.
 */
export function excerptSpacing(score: Score, referenceText: string, measures: Range): ExcerptSpacing {
  const setup = resolveScorePageSetup(score, 0);
  const page = pageLayoutParameters(setup, "page");
  const margin = EXCERPT_MARGIN_SP * setup.spatiumMm;
  const excerpt = pageLayoutParameters(
    { ...setup, continuousVertical: true, margins: { top: margin, bottom: margin, left: margin, right: margin } },
    "page",
  );
  return {
    page: { spatium: page.sp, pageWidth: page.pageWidthPx, pageSetupJson: page.pageSetupJson },
    excerptPage: { spatium: excerpt.sp, pageWidth: excerpt.pageWidthPx, pageSetupJson: excerpt.pageSetupJson },
    referenceText,
    measures,
    marginRight: margin * PX_PER_MM,
  };
}

export function describeRange(range: Range | undefined): string {
  if (!range) return "None";
  const [start, end] = range;
  return start === end ? `Measure ${start + 1}` : `Measures ${start + 1}–${end + 1}`;
}
