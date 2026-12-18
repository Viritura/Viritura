import { measureBeats, type Duration, type Score } from "@viritura/core";
import { toast } from "sonner";
import { computeUsedBeats, getActiveTimeSignature } from "../commands/cursorCommands";
import { durationToBeats } from "../commands/noteCommands";
import { isPercussionPart } from "../score/kitInput";
import {
  createRhythmMarkingCopy,
  resolveRhythmEntry,
  type PositionedRhythmSlot,
  type RhythmMarkingCopy,
  type RhythmSlot,
} from "../score/rhythmLock";
import type { LaneRef } from "../voiceLanes";
import type { KeyboardHandlerContext } from "./types";

export interface NoteEntryTiming {
  measureIdx: number;
  beatPos: number;
  realBeats: number;
  duration: Duration;
  rhythmSlot?: RhythmSlot;
  continuations?: PositionedRhythmSlot[];
  markingCopy?: RhythmMarkingCopy;
}

export function planNoteEntryTiming(
  ctx: KeyboardHandlerContext,
  score: Score,
  target: { partIndex: number; staffIdx: number; lane: LaneRef },
): NoteEntryTiming | null {
  const ni = ctx.getNoteInput();
  let measureIdx = ni.cursorPosition?.measureIndex ?? 0;
  let beatPos = ni.cursorPosition?.beatPosition ?? computeUsedBeats(score, 0, target.partIndex, target.lane);
  if (beatPos >= measureBeats(getActiveTimeSignature(score, measureIdx)) - 1e-9) {
    measureIdx++;
    beatPos = 0;
  }
  if (!ni.rhythmSource) {
    const duration: Duration = { base: ni.currentDuration, ...(ni.dotCount > 0 ? { dots: ni.dotCount } : {}) };
    return { measureIdx, beatPos, duration, realBeats: durationToBeats(duration) };
  }

  const resolved = resolveRhythmEntry(score, ni.rhythmSource, measureIdx, beatPos, !ni.isRest && !ni.currentGraceType);
  if (resolved.kind !== "slot") {
    if (resolved.measureIndex !== measureIdx || resolved.beatPosition !== beatPos) {
      ctx.setCursor({
        measureIndex: resolved.measureIndex,
        beatPosition: resolved.beatPosition,
        partIndex: target.partIndex,
        staffIndex: target.staffIdx,
      });
    }
    if (resolved.kind === "exhausted") {
      ctx.setRhythmSource(null);
      toast.info("Rhythm source ended; switched to manual entry");
    } else {
      toast.info("Move the input cursor to a source rhythm boundary");
    }
    return null;
  }

  const part = score.parts[target.partIndex];
  return {
    measureIdx: resolved.measureIndex,
    beatPos: resolved.beatPosition,
    duration: { ...resolved.slot.duration },
    realBeats: resolved.slot.realBeats,
    rhythmSlot: resolved.slot,
    continuations: part && !isPercussionPart(part) ? resolved.continuations : undefined,
    markingCopy:
      !ni.isRest && !ni.currentGraceType
        ? createRhythmMarkingCopy(score, ni.rhythmSource, ni.rhythmCopyOptions)
        : undefined,
  };
}
