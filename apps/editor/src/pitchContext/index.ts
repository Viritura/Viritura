import type { Score, Transposition } from "@viritura/core";

/**
 * The written-display interval of a part. A part's transposition is fixed;
 * a player changing instrument or crook switches to another part.
 */
export function resolveDisplayTransposition(
  score: Score,
  partIndex: number,
  _measureIndex = 0,
  _position: readonly [number, number] = [0, 1],
  scoreIndex = 0,
): Transposition | undefined {
  const part = score.parts[partIndex];
  if (!part) return undefined;
  const { transposition } = part;
  return score.scores?.[scoreIndex]?.useWritten || transposition?.prefersWrittenPitches ? transposition : undefined;
}

/** Circle-of-fifths spelling of the displayed key, including the active enharmonic flip. */
export function resolveDisplayKeyFifths(concertFifths: number, transposition: Transposition | undefined): number {
  if (!transposition) return concertFifths;
  const { halfSteps, staffDistance } = transposition.interval;
  let fifths = concertFifths + 7 * halfSteps - 12 * staffDistance;
  const flipAt = transposition.keyFifthsFlipAt;
  if (flipAt !== undefined) {
    if (flipAt >= 0 && fifths >= flipAt) fifths -= 12;
    else if (flipAt < 0 && fifths <= flipAt) fifths += 12;
  }
  return fifths;
}
