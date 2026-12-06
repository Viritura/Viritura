import type { PartMeasure, Score, SequenceContent } from "@viritura/core";
import type { NavigationEntry, NavigationIndex } from "./NavigationIndex";
import { collectMeasureNavigationEntries } from "./navigationIndexBuilder";

type MeasureSlice = readonly [partIndex: number, measureIndex: number];

function rhythmShape(content: readonly SequenceContent[]): unknown[] {
  return content.map((item) => {
    switch (item.type) {
      case "event":
        return [item.type, item.id, item.duration];
      case "space":
        return [item.type, item.duration];
      case "grace":
        return [item.type, item.graceType, rhythmShape(item.content)];
      case "tuplet":
        return [item.type, item.inner, item.outer, rhythmShape(item.content)];
      case "tremolo":
        return [item.type, item.outer, item.individualDuration, rhythmShape(item.content)];
    }
  });
}

/** Durations and rhythmic containers, which define navigable structure even when entries look alike. */
function sameRhythm(a: PartMeasure | undefined, b: PartMeasure | undefined): boolean {
  if (!a || !b) return a === b;
  if (a.sequences.length !== b.sequences.length) return false;
  for (let s = 0; s < b.sequences.length; s++) {
    const before = a.sequences[s]!;
    const after = b.sequences[s]!;
    if (before === after) continue;
    if (
      before.fullMeasure !== after.fullMeasure &&
      JSON.stringify(before.fullMeasure) !== JSON.stringify(after.fullMeasure)
    ) {
      return false;
    }
    if (JSON.stringify(rhythmShape(before.content)) !== JSON.stringify(rhythmShape(after.content))) return false;
  }
  return true;
}

/**
 * Measures whose identity changed between two structurally shared scores, or
 * null when the change can alter the index beyond those measures.
 */
function changedMeasureSlices(prev: Score, next: Score): MeasureSlice[] | null {
  const slices: MeasureSlice[] = [];
  if (prev.global !== next.global) {
    const before = prev.global.measures;
    const after = next.global.measures;
    if (before.length !== after.length) return null;
    for (let m = 0; m < after.length; m++) {
      const a = before[m];
      const b = after[m];
      if (a === b) continue;
      // Key signatures and barlines produce an entry in every part.
      if (!a?.key !== !b?.key || !a?.barline !== !b?.barline) return null;
      slices.push([-1, m]);
    }
  }
  if (prev.parts.length !== next.parts.length) return null;
  for (let p = 0; p < next.parts.length; p++) {
    const a = prev.parts[p];
    const b = next.parts[p];
    if (a === b) continue;
    if (!a || !b || a.measures.length !== b.measures.length) return null;
    for (let m = 0; m < b.measures.length; m++) {
      if (a.measures[m] === b.measures[m]) continue;
      if (!sameRhythm(a.measures[m], b.measures[m])) return null;
      slices.push([p, m]);
    }
  }
  return slices;
}

function sliceStart(entries: readonly NavigationEntry[], p: number, m: number): number {
  let lo = 0;
  let hi = entries.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    const e = entries[mid]!;
    if (e.partIndex < p || (e.partIndex === p && e.measureIndex < m)) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

function sameEntry(a: NavigationEntry, b: NavigationEntry): boolean {
  return (
    a.elementId === b.elementId &&
    a.elementType === b.elementType &&
    a.partIndex === b.partIndex &&
    a.measureIndex === b.measureIndex &&
    a.sequenceIndex === b.sequenceIndex &&
    a.eventIndex === b.eventIndex &&
    a.tupletIndex === b.tupletIndex &&
    a.isRest === b.isRest &&
    a.sortKey === b.sortKey
  );
}

function sliceMatches(
  entries: readonly NavigationEntry[],
  fresh: readonly NavigationEntry[],
  slice: MeasureSlice,
): boolean {
  const [p, m] = slice;
  const start = sliceStart(entries, p, m);
  for (let i = 0; i < fresh.length; i++) {
    const old = entries[start + i];
    if (!old || !sameEntry(old, fresh[i]!)) return false;
  }
  const after = entries[start + fresh.length];
  return !after || after.partIndex !== p || after.measureIndex !== m;
}

/**
 * Return the previous index when the edit from `prev` to `next` leaves every
 * navigation entry and every duration unchanged (for example a pitch or
 * articulation edit), so those keystrokes avoid rebuilding the whole index.
 * Returns null when the navigable structure or rhythm changed and the caller
 * must rebuild.
 */
export function reuseNavigationIndex(prev: Score, index: NavigationIndex, next: Score): NavigationIndex | null {
  if (prev === next) return index;
  const slices = changedMeasureSlices(prev, next);
  if (!slices) return null;
  for (const slice of slices) {
    if (!sliceMatches(index.entries, collectMeasureNavigationEntries(next, slice[0], slice[1]), slice)) return null;
  }
  return index;
}
