/**
 * Edit routing for staves shared by a switching performer's parts.
 *
 * A performer's parts appear on the same layout staves, but only the part
 * the performer is playing at a given bar may hold notes there. Edits aimed
 * at any of the performer's parts therefore go to the part active at the
 * edited position.
 */
import { activePerformerPart, isPartActiveAt, switchingPerformerOfPart, type Score } from "@viritura/core";

/** The index of the part that receives edits aimed at `partIndex` at the given position. */
export function activePerformerPartIndex(
  score: Score,
  partIndex: number,
  measureIndex: number,
  position: readonly [number, number] = [0, 1],
): number {
  const partId = score.parts[partIndex]?.id;
  const performer = switchingPerformerOfPart(score, partId);
  if (!performer) return partIndex;
  const active = activePerformerPart(score, performer, measureIndex, position);
  const activeIndex = active === undefined ? -1 : score.parts.findIndex((part) => part.id === active);
  return activeIndex >= 0 ? activeIndex : partIndex;
}

/**
 * Keep only one source per switching performer: the part it plays at
 * `measureIndex`. Other staff sources are unaffected.
 */
export function activeSourcePartIndices(score: Score, partIndices: readonly number[], measureIndex: number): number[] {
  return partIndices.filter((partIndex) => isPartActiveAt(score, score.parts[partIndex]?.id, measureIndex));
}
