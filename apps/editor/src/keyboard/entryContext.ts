import type { Score } from "@viritura/core";
import type { KeyboardHandlerContext, NoteEntryContext } from "./types";
import {
  currentLaneRef,
  normalizePartLocalStaffIndex,
  resolveActiveClefForStaff,
  resolveOttavaShift,
  resolveSeqIndex,
} from "./noteInputShared";
import { activePerformerPartIndex } from "../score/performerActivePart";
import { beatPositionToFraction } from "../app/timedAnnotationPosition";

export function buildEntryContext(ctx: KeyboardHandlerContext, currentScore: Score): NoteEntryContext {
  const ni = ctx.getNoteInput();
  const cursorMeasure = ni.cursorPosition?.measureIndex ?? 0;
  const cursorBeat = ni.cursorPosition?.beatPosition ?? 0;
  // A switching performer's shared staff edits the part it plays at the cursor.
  const partIndex = activePerformerPartIndex(
    currentScore,
    ni.cursorPosition?.partIndex ?? 0,
    cursorMeasure,
    beatPositionToFraction(cursorBeat),
  );
  const staffIdx = normalizePartLocalStaffIndex(currentScore, partIndex, ni.cursorPosition?.staffIndex ?? 0);
  const voice = resolveSeqIndex(currentScore, ctx);
  const lane = currentLaneRef(currentScore, ctx);
  const activeClef = resolveActiveClefForStaff(currentScore, partIndex, staffIdx, cursorMeasure, cursorBeat);
  const ottavaShift = resolveOttavaShift(currentScore, partIndex, staffIdx, cursorMeasure, cursorBeat);
  return { partIndex, staffIdx, cursorMeasure, cursorBeat, voice, lane, activeClef, ottavaShift };
}
