import type { Score, Tuplet } from "@viritura/core";
import type { ScorePosition } from "@viritura/playback";
import { extractMeasureIndex, resolveEventLocation } from "../../score/ElementPath";
import { durationToBeats } from "../../commands/noteCommands";
import type { SelectionState } from "../../store/selectionStore";

/**
 * Compute the authored playback start position for the current selection, or
 * `undefined` if the selection doesn't pinpoint an event or measure.
 */
export function computeSelectionStartPosition(sel: SelectionState, score: Score | null): ScorePosition | undefined {
  if (!score) return undefined;
  if (sel.kind === "measure") {
    return { measureIndex: Math.min(sel.startMeasure, sel.endMeasure), beat: 0 };
  }
  if (sel.kind !== "single") return undefined;
  const measureIndex = extractMeasureIndex(sel.elementId);
  if (measureIndex === undefined) return undefined;
  const loc = resolveEventLocation(sel.elementId, score);
  const beat = loc ? computeBeatOffset(score, loc.partIndex, loc.measureIndex, loc.sequenceIndex, loc.eventIndex) : 0;
  return { measureIndex, beat };
}

function computeBeatOffset(
  score: Score,
  partIndex: number,
  measureIndex: number,
  sequenceIndex: number,
  eventIndex: number,
): number {
  const seq = score.parts[partIndex]?.measures[measureIndex]?.sequences[sequenceIndex];
  if (!seq) return 0;
  let beat = 0;
  let flatIdx = 0;
  for (const item of seq.content) {
    if (flatIdx >= eventIndex) break;
    if (item.type === "tuplet") {
      const innerCount = item.content.filter((c) => c.type === "event").length;
      const remaining = eventIndex - flatIdx;
      if (remaining <= innerCount) {
        beat += beatOffsetWithinTuplet(item, remaining);
        return beat;
      }
      const outerBeats = (item.outer.multiple ?? 1) * durationToBeats(item.outer.duration);
      beat += outerBeats;
      flatIdx += innerCount;
    } else if (item.type === "event") {
      beat += durationToBeats(item.duration);
      flatIdx++;
    }
  }
  return beat;
}

type TupletItem = Tuplet;

function beatOffsetWithinTuplet(item: TupletItem, remaining: number): number {
  const outerBeats = (item.outer.multiple ?? 1) * durationToBeats(item.outer.duration);
  const innerBeats = durationToBeats(item.inner.duration) * item.inner.multiple;
  const scale = innerBeats > 0 ? outerBeats / innerBeats : 1;
  let beat = 0;
  let inner = 0;
  for (const ev of item.content) {
    if (inner >= remaining) break;
    if (ev.type === "event" && ev.duration) {
      beat += durationToBeats(ev.duration) * scale;
      inner++;
    }
  }
  return beat;
}
