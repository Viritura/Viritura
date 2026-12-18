/**
 * Helpers extracted from `handleNoteInputArrowUpDown` to keep the dispatcher slim.
 * Splits plain-arrow navigation, transpose-target lookup, and per-arrow
 * transposition into separate units.
 */

import type { Score, Pitch } from "@viritura/core";
import { isRest } from "@viritura/core";
import type { CursorPosition } from "./types";
import {
  transposePitchChromatic,
  transposePitchDiatonic,
  resolveKeyAtMeasure,
  resolveWrittenPitchFromSounding,
} from "../commands/transposeCommands";
import { durationToBeats, findLastNoteEvent, sequenceContentBeats } from "../commands/noteCommands";
import { produce } from "../score/scoreClone";
import type { KeyboardHandlerContext } from "./types";
import { beatPositionToFraction, eventBeatPosition } from "../app/timedAnnotationPosition";
import { resolveActiveClefForStaff, resolveOttavaShift, resolveStaffPitchAnchor } from "./noteInputShared";
import { defaultPitchForClef } from "../input/octaveLogic";
import { isPercussionPart } from "../score/kitInput";
import { resolveVoiceTarget, type LaneRef } from "../voiceLanes";

type NoteInputCursorSnapshot = CursorPosition;

/** Plain arrow (no modifiers): move cursor between parts/staves.
 *  Returns true if movement was handled, false to fall through to transpose. */
export function navigateNoteInputStaffPart(
  direction: "up" | "down",
  ctx: KeyboardHandlerContext,
  currentScore: Score,
  cursor: NoteInputCursorSnapshot,
): boolean {
  const partIndex = cursor.partIndex ?? 0;
  const part = currentScore.parts[partIndex];
  const partCount = currentScore.parts.length;
  const staffCount = part?.staves ?? 1;
  const staffIdx = cursor.staffIndex ?? 0;
  let newStaffIdx = staffIdx;
  let newPartIndex = partIndex;

  if (direction === "up" && staffIdx > 0) {
    newStaffIdx = staffIdx - 1;
    ctx.setCursor({ ...cursor, staffIndex: newStaffIdx });
  } else if (direction === "down" && staffIdx < staffCount - 1) {
    newStaffIdx = staffIdx + 1;
    ctx.setCursor({ ...cursor, staffIndex: newStaffIdx });
  } else if (direction === "up" && partIndex > 0) {
    newPartIndex = partIndex - 1;
    newStaffIdx = 0;
    ctx.setCursor({ ...cursor, partIndex: newPartIndex, staffIndex: 0 });
  } else if (direction === "down" && partIndex < partCount - 1) {
    newPartIndex = partIndex + 1;
    newStaffIdx = 0;
    ctx.setCursor({ ...cursor, partIndex: newPartIndex, staffIndex: 0 });
  } else {
    return true; // no movement happened but the key was handled
  }

  if (newPartIndex !== partIndex || newStaffIdx !== staffIdx) {
    const ott = resolveOttavaShift(currentScore, newPartIndex, newStaffIdx, cursor.measureIndex, cursor.beatPosition);
    if (isPercussionPart(currentScore.parts[newPartIndex])) {
      const clef = resolveActiveClefForStaff(
        currentScore,
        newPartIndex,
        newStaffIdx,
        cursor.measureIndex,
        cursor.beatPosition,
      );
      ctx.setLastPitch(defaultPitchForClef(clef, ott));
      return true;
    }
    ctx.setLastPitch(
      resolveStaffPitchAnchor(
        currentScore,
        newPartIndex,
        newStaffIdx,
        cursor.measureIndex,
        cursor.beatPosition,
        { lane: ctx.getNoteInput().currentVoice, staff: newStaffIdx + 1 },
        ott,
      ),
    );
  }
  return true;
}

interface TransposeLoc {
  measureIndex: number;
  /** The voice lane's sequence in `measureIndex` — lanes move between slots bar to bar. */
  sequenceIndex: number;
  eventIndex: number;
}

/** Find the note event to transpose: prefer the event at the cursor's beat,
 *  otherwise fall back to the last note in the voice. */
export function findTransposeTarget(
  currentScore: Score,
  ctx: KeyboardHandlerContext,
  cursor: NoteInputCursorSnapshot,
  lane: LaneRef,
): TransposeLoc | null {
  const partIndex = cursor.partIndex ?? 0;
  const sequences = currentScore.parts[partIndex]?.measures[cursor.measureIndex]?.sequences ?? [];
  const voiceIdx = resolveVoiceTarget(sequences, lane);
  const seq = voiceIdx === undefined ? undefined : sequences[voiceIdx];
  if (seq && voiceIdx !== undefined) {
    let accBeats = 0;
    for (let i = 0; i < seq.content.length; i++) {
      const ev = seq.content[i];
      if (!ev) continue;
      // Containers (tuplet/tremolo/grace/space) aren't top-level transpose
      // targets, but their real-time beats must still advance accBeats so the
      // threshold test below doesn't mis-fire on a later top-level event.
      if (ev.type !== "event") {
        accBeats += sequenceContentBeats(ev);
        continue;
      }
      const evBeats = durationToBeats(ev.duration);
      if (accBeats + evBeats >= cursor.beatPosition - 1e-9 && !isRest(ev)) {
        return { measureIndex: cursor.measureIndex, sequenceIndex: voiceIdx, eventIndex: i };
      }
      accBeats += evBeats;
    }
  }
  const last = findLastNoteEvent(currentScore, partIndex, lane);
  return last?.sequenceIndex === undefined ? null : { ...last, sequenceIndex: last.sequenceIndex };
}

function pickTransposeMode(e: KeyboardEvent): "octave" | "diatonic" | "chromatic" | null {
  const mod = e.ctrlKey || e.metaKey;
  if (mod && e.altKey && !e.shiftKey) return "octave";
  if (!mod && e.altKey && e.shiftKey) return "chromatic";
  if (!mod && e.altKey) return "diatonic";
  return null;
}

function applyTransposeToNotes(
  notes: { pitch: Pitch }[],
  mode: "octave" | "diatonic" | "chromatic",
  direction: 1 | -1,
  keyFifths: number,
): void {
  if (mode === "octave") {
    const semitones = 12 * direction;
    for (const note of notes) note.pitch = transposePitchChromatic(note.pitch, semitones);
  } else if (mode === "diatonic") {
    for (const note of notes) note.pitch = transposePitchDiatonic(note.pitch, direction, keyFifths);
  } else {
    for (const note of notes) note.pitch = transposePitchChromatic(note.pitch, direction);
  }
}

function updateOctaveMemoryFromEvent(
  ctx: KeyboardHandlerContext,
  currentScore: Score,
  resultScore: Score,
  partIndex: number,
  loc: TransposeLoc,
): void {
  const ev =
    resultScore.parts[partIndex]?.measures[loc.measureIndex]?.sequences[loc.sequenceIndex]?.content[loc.eventIndex];
  if (!ev || ev.type !== "event" || !ev.notes?.length) return;
  const firstNote = ev.notes[0];
  if (!firstNote) return;
  const sequence = resultScore.parts[partIndex]?.measures[loc.measureIndex]?.sequences[loc.sequenceIndex];

  ctx.setLastPitch(
    resolveWrittenPitchFromSounding(
      firstNote.pitch,
      currentScore,
      partIndex,
      resolveKeyAtMeasure(currentScore, loc.measureIndex),
      loc.measureIndex,
      beatPositionToFraction(sequence ? eventBeatPosition(sequence, loc) : 0),
      ctx.getConfig().selectedScoreIndex,
    ),
  );
}

/** Apply transposition (octave / diatonic / chromatic) to the located event. */
export function applyArrowTranspose(
  e: KeyboardEvent,
  ctx: KeyboardHandlerContext,
  currentScore: Score,
  cursor: NoteInputCursorSnapshot,
  loc: TransposeLoc,
): void {
  const mode = pickTransposeMode(e);
  if (!mode) return;
  const direction: 1 | -1 = e.key === "ArrowUp" ? 1 : -1;
  const partIndex = cursor.partIndex ?? 0;
  const keyFifths = resolveKeyAtMeasure(currentScore, cursor.measureIndex ?? 0);

  const newScore = produce(currentScore, (draft) => {
    const ev =
      draft.parts[partIndex]?.measures[loc.measureIndex]?.sequences[loc.sequenceIndex]?.content[loc.eventIndex];
    if (ev && ev.type === "event" && ev.notes?.length) {
      applyTransposeToNotes(ev.notes, mode, direction, keyFifths);
    }
  });
  if (newScore !== currentScore) {
    ctx.updateScore(newScore);
    updateOctaveMemoryFromEvent(ctx, currentScore, newScore, partIndex, loc);
  }
}
