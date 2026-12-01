import type { RhythmicPosition, SequenceContent } from "@viritura/core";
import { reduceFraction } from "@viritura/core";
import { durationToBeats, sequenceContentBeats } from "./noteCommands";

/**
 * Compute the rhythmic position (fraction) of an event at a given index
 * by summing durations of all preceding events.
 */
export function computeEventPosition(
  content: readonly SequenceContent[],
  eventIndex: number,
  tupletIndex?: number,
): RhythmicPosition | null {
  if (eventIndex < 0) return null;

  let beatSum = 0;

  if (tupletIndex !== undefined) {
    if (tupletIndex < 0 || tupletIndex >= content.length) return null;
    for (let i = 0; i < tupletIndex; i++) {
      const item = content[i];
      if (item) beatSum += sequenceContentBeats(item);
    }
    const tuplet = content[tupletIndex];
    if (!tuplet || tuplet.type !== "tuplet" || eventIndex >= tuplet.content.length) return null;
    let innerBeatSum = 0;
    for (let i = 0; i < eventIndex; i++) {
      const item = tuplet.content[i];
      if (item) innerBeatSum += sequenceContentBeats(item);
    }
    const innerBeats = tuplet.inner.multiple * durationToBeats(tuplet.inner.duration);
    const outerBeats = tuplet.outer.multiple * durationToBeats(tuplet.outer.duration);
    beatSum += innerBeats > 0 ? innerBeatSum * (outerBeats / innerBeats) : 0;
  } else {
    if (eventIndex >= content.length) return null;
    for (let i = 0; i < eventIndex; i++) {
      const item = content[i];
      if (item) beatSum += sequenceContentBeats(item);
    }
  }

  // Convert beats to a fraction with denominator 1 (beats are in quarter-note units)
  // Use [numerator * 4, denominator * 4] to express as fraction of whole note
  // MNX uses fractions of a whole note: 1 quarter = 1/4
  return {
    fraction: reduceFraction(Math.round(beatSum * 256), 1024),
  };
}

export function samePosition(a: RhythmicPosition, b: RhythmicPosition): boolean {
  return a.fraction[0] === b.fraction[0] && a.fraction[1] === b.fraction[1];
}
