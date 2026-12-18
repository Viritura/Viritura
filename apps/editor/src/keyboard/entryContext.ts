import type { Score } from "@viritura/core";
import type { KeyboardHandlerContext, NoteEntryContext } from "./types";
import {
  currentLaneRef,
  normalizePartLocalStaffIndex,
  resolveActiveClefForStaff,
  resolveOttavaShift,
  resolveSeqIndex,
} from "./noteInputShared";

export function buildEntryContext(ctx: KeyboardHandlerContext, currentScore: Score): NoteEntryContext {
  const ni = ctx.getNoteInput();
  const partIndex = ni.cursorPosition?.partIndex ?? 0;
  const staffIdx = normalizePartLocalStaffIndex(currentScore, partIndex, ni.cursorPosition?.staffIndex ?? 0);
  const cursorMeasure = ni.cursorPosition?.measureIndex ?? 0;
  const cursorBeat = ni.cursorPosition?.beatPosition ?? 0;
  const voice = resolveSeqIndex(currentScore, ctx);
  const lane = currentLaneRef(currentScore, ctx);
  const activeClef = resolveActiveClefForStaff(currentScore, partIndex, staffIdx, cursorMeasure, cursorBeat);
  const ottavaShift = resolveOttavaShift(currentScore, partIndex, staffIdx, cursorMeasure, cursorBeat);
  return { partIndex, staffIdx, cursorMeasure, cursorBeat, voice, lane, activeClef, ottavaShift };
}
