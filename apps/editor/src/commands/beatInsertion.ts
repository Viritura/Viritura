import { isRest, tupletTimeScale, type NoteEvent, type Sequence, type TimeSignature } from "@viritura/core";
import { createRest, decomposeRestsAtPosition, durationToBeats, sequenceContentBeats } from "./noteCommandsDurations";

/** A note or rest event with its onset in the measure, as seen by beat-addressed insertion. */
export interface EventAtPosition {
  event: NoteEvent;
  /** Index in the content array (top-level, or inside a tuplet). */
  index: number;
  beatPosition: number;
  /** If inside a tuplet, the index of the tuplet in the top-level content array. */
  tupletIndex?: number;
  /** Duration scaling factor for events inside tuplets (outer/inner). */
  durationScale: number;
}

/** Snap-grid onsets are rounded to 1/1000 beat; treat anything this close as the same onset. */
const ONSET_TOLERANCE = 0.005;

/** Get beat positions of all note events in a sequence, including inside tuplets. */
export function getEventPositions(sequence: Sequence): EventAtPosition[] {
  const result: EventAtPosition[] = [];
  let pos = 0;
  for (let i = 0; i < sequence.content.length; i++) {
    const item = sequence.content[i]!;
    if (item.type === "tuplet") {
      const scale = tupletTimeScale(item);
      for (let j = 0; j < item.content.length; j++) {
        const ev = item.content[j]!;
        if (ev.type === "event") {
          result.push({ event: ev, index: j, beatPosition: pos, tupletIndex: i, durationScale: scale });
        }
        pos += sequenceContentBeats(ev) * scale;
      }
    } else if (item.type === "event") {
      result.push({ event: item, index: i, beatPosition: pos, durationScale: 1 });
      pos += durationToBeats(item.duration);
    }
  }
  return result;
}

function positionedEventEnd(position: EventAtPosition): number {
  return position.beatPosition + durationToBeats(position.event.duration) * position.durationScale;
}

/**
 * Index into `positions` of the event an insertion at `beatPosition` targets, or -1
 * when the beat lies beyond existing content. An event whose onset matches wins
 * first (tuplet onsets can round to just inside the previous event's range);
 * otherwise the event whose span contains the beat.
 */
export function findInsertionTarget(positions: readonly EventAtPosition[], beatPosition: number): number {
  const onsetMatch = positions.findIndex((ep) => Math.abs(beatPosition - ep.beatPosition) < ONSET_TOLERANCE);
  if (onsetMatch !== -1) return onsetMatch;
  return positions.findIndex(
    (ep) => beatPosition >= ep.beatPosition + ONSET_TOLERANCE && beatPosition < positionedEventEnd(ep) - 1e-9,
  );
}

/** Pad the sequence with metrically decomposed rests from the end of its content up to `beatPosition`. */
export function fillRestsUpToBeat(
  sequence: Sequence,
  positions: readonly EventAtPosition[],
  beatPosition: number,
  time: TimeSignature,
): void {
  const totalBeats = positions.reduce((sum, ep) => sum + durationToBeats(ep.event.duration) * ep.durationScale, 0);
  const gap = beatPosition - totalBeats;
  if (gap <= 1e-9) return;
  for (const duration of decomposeRestsAtPosition(gap, totalBeats, time)) {
    sequence.content.push(createRest(duration));
  }
}

/** The last position index an insertion overwrites, and the beat where that overwritten span ends. */
export interface ConsumedSpan {
  endIndex: number;
  endBeat: number;
}

/**
 * Extend an overwrite from `targetIndex` (whose span ends at `targetEndBeat`) across
 * following rests until it reaches `insertEndBeat`. Stops at the first non-rest
 * and never crosses into or out of a tuplet.
 */
export function consumeFollowingRests(
  positions: readonly EventAtPosition[],
  targetIndex: number,
  targetEndBeat: number,
  insertEndBeat: number,
): ConsumedSpan {
  const tupletIndex = positions[targetIndex]?.tupletIndex;
  let endIndex = targetIndex;
  let endBeat = targetEndBeat;
  while (endBeat < insertEndBeat - 1e-9 && endIndex + 1 < positions.length) {
    const next = positions[endIndex + 1]!;
    if (!isRest(next.event)) break;
    if (next.tupletIndex !== tupletIndex) break;
    endIndex++;
    endBeat = positionedEventEnd(next);
  }
  return { endIndex, endBeat };
}
