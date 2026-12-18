/**
 * `handleNoteEntry` and supporting helpers — split out of noteInputHandlers.ts
 * to keep the keypress dispatcher slim. Handles letter-key note entry
 * (chord-stacking via Shift, condensing-aware redistribution, fallback append-measure
 * insertion) and the post-entry slur wiring.
 */

import type { Score, Pitch, Duration } from "@viritura/core";
import { appendMeasure, measureBeats } from "@viritura/core";
import { toast } from "sonner";
import {
  addSlur,
  findLastNoteEvent,
  durationToBeats,
  addNoteWithAutoTie,
  addRest,
  addGraceNote,
  addPitchToChord,
} from "../commands/noteCommands";
import {
  findCondensingStaff,
  resolveEditTargets,
  detectCondensingMode,
  getActiveLayoutId,
} from "../score/condensingRouter";
import { mirrorTupletAt, resolveRhythmSlot, type RhythmSlot } from "../score/rhythmLock";
import { redistributeChordAcrossSources } from "../score/condensingChord";
import {
  getKeySignatureAlter,
  midiNoteToPitch,
  resolveKeyAtMeasure,
  resolveEntryPitch,
  resolveWrittenPitchFromSounding,
} from "../commands/transposeCommands";
import { prevailingAlterationAtPosition } from "../commands/accidentalCommands";
import {
  getActiveTimeSignature,
  computeUsedBeats,
  advanceCursorAfterEntry,
  advancePastEventAtCursor,
} from "../commands/cursorCommands";
import { closestOctave, aboveOctave, defaultPitchForClef } from "../input/octaveLogic";
import {
  isPercussionPart,
  kitComponentForMidiNumber,
  kitComponentForPitch,
  midiNumberForKitComponent,
} from "../score/kitInput";
import { cloneScore, produce } from "../score/scoreClone";
import type { KeyboardHandlerContext, NoteEntryContext as EntryContext } from "./types";
import type { CursorPosition } from "../store/noteInputStore";
import {
  resolveActiveClefForStaff,
  normalizePartLocalStaffIndex,
  resolveOttavaShift,
  staffPositionForPitch,
  emitOptimisticNoteInput,
  resolveSeqIndex,
  currentLaneRef,
} from "./noteInputShared";
import { prepareLaneSequence, type LaneRef, type VoiceTarget } from "../voiceLanes";
import { findHighestPitchAtLoc, findNoteAtCursorLoc, resolveChordTarget, type ChordTargetLoc } from "./chordTarget";
import { resolveDisplayKeyFifths, resolveDisplayTransposition } from "../pitchContext";
import { beatPositionToFraction } from "../app/timedAnnotationPosition";

function clearExplicitAccidentalAfterPitchedEntry(ctx: KeyboardHandlerContext): void {
  const noteInput = ctx.getNoteInput();
  if (!noteInput.isRest && noteInput.currentAccidental !== null) {
    ctx.setAccidental(null);
  }
}

function buildEntryContext(ctx: KeyboardHandlerContext, currentScore: Score): EntryContext {
  const ni = ctx.getNoteInput();
  const partIndex = ni.cursorPosition?.partIndex ?? 0;
  const staffIdx = normalizePartLocalStaffIndex(currentScore, partIndex, ni.cursorPosition?.staffIndex ?? 0);
  const cursorMeasure = ni.cursorPosition?.measureIndex ?? 0;
  const cursorBeat = ni.cursorPosition?.beatPosition ?? 0;
  const voice = resolveSeqIndex(currentScore, ctx);
  const lane = currentLaneRef(currentScore, ctx);
  const activeClef = resolveActiveClefForStaff(currentScore, partIndex, staffIdx, cursorMeasure);
  const ottavaShift = resolveOttavaShift(currentScore, partIndex, staffIdx, cursorMeasure, cursorBeat);
  return { partIndex, staffIdx, cursorMeasure, cursorBeat, voice, lane, activeClef, ottavaShift };
}

function applyAccidentalToPitch(
  pitch: Pitch,
  ctx: KeyboardHandlerContext,
  currentScore: Score,
  entryCtx: EntryContext,
): void {
  const ni = ctx.getNoteInput();
  const acc = ni.currentAccidental;
  if (acc === "sharp") pitch.alter = 1;
  else if (acc === "flat") pitch.alter = -1;
  else if (acc === "double-sharp") pitch.alter = 2;
  else if (acc === "double-flat") pitch.alter = -2;
  else if (acc === "triple-sharp") pitch.alter = 3;
  else if (acc === "triple-flat") pitch.alter = -3;
  else if (acc === "natural") pitch.alter = 0;
  else {
    const transposition = resolveDisplayTransposition(
      currentScore,
      entryCtx.partIndex,
      entryCtx.cursorMeasure,
      beatPositionToFraction(entryCtx.cursorBeat),
      ctx.getConfig().selectedScoreIndex,
    );
    const keyFifths = resolveDisplayKeyFifths(resolveKeyAtMeasure(currentScore, entryCtx.cursorMeasure), transposition);
    const keyAlter = getKeySignatureAlter(pitch.step, keyFifths);
    if (keyAlter !== 0) {
      pitch.alter = keyAlter;
    }
  }
}

function buildEntryPitch(
  step: string,
  ctx: KeyboardHandlerContext,
  currentScore: Score,
  entryCtx: EntryContext,
): { pitch: Pitch; writtenPitch: Pitch } {
  const ni = ctx.getNoteInput();
  const typedStep = step as Pitch["step"];
  const refPitch = ni.lastPitch ?? defaultPitchForClef(entryCtx.activeClef, entryCtx.ottavaShift);
  const octave = closestOctave(typedStep, refPitch);
  const written: Pitch = { step: typedStep, octave };
  applyAccidentalToPitch(written, ctx, currentScore, entryCtx);

  // Single source of truth for the written→sounding split (shared with the
  // click path): octave memory uses the written pitch; storage and preview
  // use the sounding pitch.
  let { written: writtenPitch, sounding } = resolveEntryPitch(
    written,
    currentScore,
    entryCtx.partIndex,
    resolveKeyAtMeasure(currentScore, entryCtx.cursorMeasure),
    entryCtx.cursorMeasure,
    beatPositionToFraction(entryCtx.cursorBeat),
    ctx.getConfig().selectedScoreIndex,
  );
  if (ni.currentAccidental === null) {
    const inheritedAlter = prevailingAlterationAtPosition(
      currentScore,
      entryCtx.partIndex,
      entryCtx.cursorMeasure,
      entryCtx.cursorBeat,
      sounding,
      sounding.alter ?? 0,
    );
    const soundingDelta = inheritedAlter - (sounding.alter ?? 0);
    if (soundingDelta !== 0) {
      const adjustedWrittenAlter = (writtenPitch.alter ?? 0) + soundingDelta;
      const adjustedWritten = { ...writtenPitch };
      if (adjustedWrittenAlter === 0) delete adjustedWritten.alter;
      else adjustedWritten.alter = adjustedWrittenAlter;
      ({ written: writtenPitch, sounding } = resolveEntryPitch(
        adjustedWritten,
        currentScore,
        entryCtx.partIndex,
        resolveKeyAtMeasure(currentScore, entryCtx.cursorMeasure),
        entryCtx.cursorMeasure,
        beatPositionToFraction(entryCtx.cursorBeat),
        ctx.getConfig().selectedScoreIndex,
      ));
    }
  }
  if (!ni.isRest) {
    const position = { measureIndex: entryCtx.cursorMeasure, fraction: beatPositionToFraction(entryCtx.cursorBeat) };
    // Percussion previews the mapped drum, not the pitch: the part plays on the
    // GM drum channel, where a pitch would sound as an unrelated instrument.
    // If the drum can't be resolved we still preview the pitch rather than go
    // silent — a wrong-sounding preview is better than no feedback at all.
    const part = currentScore.parts[entryCtx.partIndex];
    const kitComponent = part && isPercussionPart(part) ? kitComponentForPitch(part, writtenPitch) : null;
    const kitMidi =
      part && kitComponent ? midiNumberForKitComponent(part, currentScore.global?.sounds, kitComponent) : null;
    const previewMidi = ctx.previewMidi;
    if (kitMidi !== null && previewMidi) {
      setTimeout(() => previewMidi(kitMidi, entryCtx.partIndex, position), 0);
    } else {
      setTimeout(() => ctx.previewPitch(sounding, entryCtx.partIndex, position), 0);
    }
  }
  return { pitch: sounding, writtenPitch };
}

function stackPitchAboveReference(pitch: Pitch, writtenPitch: Pitch, reference: Pitch): void {
  const originalSoundingOctave = pitch.octave;
  const stackedOctave = aboveOctave(pitch.step, reference);
  const octaveDelta = stackedOctave - originalSoundingOctave;
  pitch.octave = stackedOctave;
  writtenPitch.octave = Math.max(0, Math.min(9, writtenPitch.octave + octaveDelta)) as Pitch["octave"];
}

/** Stack a pitch onto `loc`'s chord, or explain why there is nothing to stack onto. */
function tryChordEntry(
  ctx: KeyboardHandlerContext,
  currentScore: Score,
  entryCtx: EntryContext,
  loc: ChordTargetLoc | null,
  pitch: Pitch,
  writtenPitch: Pitch,
  stackAbove = true,
  kitComponentOverride?: string | null,
): void {
  const ni = ctx.getNoteInput();
  const layoutId = getActiveLayoutId(currentScore, ctx.getConfig().selectedScoreIndex ?? 0);
  const cs = ni.condensingRouting == null ? findCondensingStaff(currentScore, layoutId, entryCtx.partIndex) : null;

  if (loc && cs) {
    const highestExisting = findHighestPitchAtLoc(currentScore, cs.sourcePartIndices, loc);
    if (highestExisting && stackAbove) {
      stackPitchAboveReference(pitch, writtenPitch, highestExisting);
    }
    const resultScore = redistributeChordAcrossSources(currentScore, {
      sourcePartIndices: cs.sourcePartIndices,
      newPitch: pitch,
      duration: { base: ni.currentDuration, ...(ni.dotCount > 0 ? { dots: ni.dotCount } : {}) },
      measureIndex: loc.measureIndex,
      beatPosition: loc.beatPos,
      beats: loc.beats,
    });
    ctx.updateScore(resultScore);
    ctx.setLastPitch(writtenPitch);
    clearExplicitAccidentalAfterPitchedEntry(ctx);
    return;
  }

  if (loc) {
    const percussion = resolvePercussionEntry(currentScore, entryCtx.partIndex, writtenPitch, kitComponentOverride);
    const newScore = produce(currentScore, (draft) => {
      const targetEv =
        draft.parts[entryCtx.partIndex]?.measures[loc.measureIndex]?.sequences[loc.sequenceIndex]?.content[
          loc.eventIndex
        ];
      // Percussion letters name a staff line directly, so there is nothing to
      // stack above — the drum mapped to that line is the note being added.
      if (!percussion && stackAbove && targetEv && targetEv.type === "event" && targetEv.notes?.length) {
        const highest = targetEv.notes.reduce((hi, n) =>
          n.pitch.octave * 7 + "CDEFGAB".indexOf(n.pitch.step) > hi.pitch.octave * 7 + "CDEFGAB".indexOf(hi.pitch.step)
            ? n
            : hi,
        );
        stackPitchAboveReference(pitch, writtenPitch, highest.pitch);
      }
      addPitchToChord(draft, {
        pitch,
        measureIndex: loc.measureIndex,
        partIndex: entryCtx.partIndex,
        voice: loc.sequenceIndex,
        eventIndex: loc.eventIndex,
        ...(percussion ? { kitComponent: percussion.kitComponent } : {}),
      });
    });
    if (newScore !== currentScore) {
      ctx.updateScore(newScore);
      ctx.setLastPitch(writtenPitch);
      clearExplicitAccidentalAfterPitchedEntry(ctx);
    }
  } else {
    toast.info("Enter a note first, then use Shift+letter to add to chord");
  }
}

/**
 * A write target. Condensed-staff routing names exact source sequences by
 * index; ordinary entry names a `lane`, resolved (and created if need be) in
 * the measure actually being written.
 */
interface EntryTarget {
  partIndex: number;
  voice: number;
  lane?: LaneRef;
}

interface InsertPlan {
  measureIdx: number;
  beatPos: number;
  noteBeats: number;
  duration: Duration;
  targets: EntryTarget[];
  cursorTarget: EntryTarget;
  rhythmSlot?: RhythmSlot;
}

function planInsert(ctx: KeyboardHandlerContext, currentScore: Score, entryCtx: EntryContext): InsertPlan | null {
  const ni = ctx.getNoteInput();
  const duration: Duration = {
    base: ni.currentDuration,
    ...(ni.dotCount > 0 ? { dots: ni.dotCount } : {}),
  };
  const cursor = ni.cursorPosition;
  let measureIdx: number;
  let beatPos: number;
  if (cursor) {
    measureIdx = cursor.measureIndex;
    beatPos = cursor.beatPosition;
  } else {
    measureIdx = 0;
    beatPos = computeUsedBeats(currentScore, 0, entryCtx.partIndex, entryCtx.lane);
  }
  // If cursor is at end of measure, advance to next measure start.
  const ts = getActiveTimeSignature(currentScore, measureIdx);
  const maxBeats = measureBeats(ts);
  if (beatPos >= maxBeats - 1e-9) {
    measureIdx++;
    beatPos = 0;
  }
  let rhythmSlot: RhythmSlot | undefined;
  if (ni.rhythmSource) {
    const resolved = resolveRhythmSlot(currentScore, ni.rhythmSource, measureIdx, beatPos);
    if (resolved.kind === "exhausted") {
      ctx.setRhythmSource(null);
      toast.info("Rhythm source ended; switched to manual duration");
      return null;
    }
    if (resolved.kind === "not-at-boundary") {
      toast.info("Move the input cursor to a source rhythm boundary");
      return null;
    }
    rhythmSlot = resolved.slot;
    duration.base = rhythmSlot.duration.base;
    if (rhythmSlot.duration.dots) duration.dots = rhythmSlot.duration.dots;
    else delete duration.dots;
  }
  const resolvedNoteBeats = durationToBeats(duration);

  const layoutId = getActiveLayoutId(currentScore, ctx.getConfig().selectedScoreIndex ?? 0);
  const condensingStaff =
    ni.condensingRouting != null ? findCondensingStaff(currentScore, layoutId, entryCtx.partIndex) : null;
  const targets: EntryTarget[] = condensingStaff
    ? resolveEditTargets(
        ni.condensingRouting ?? detectCondensingMode(currentScore, condensingStaff, measureIdx),
        condensingStaff,
        // Condensing routes by the user's voice (0 = broadcast, N = divisi source N), not the bar's slot.
        entryCtx.lane.lane - 1,
      )
    : [{ partIndex: entryCtx.partIndex, voice: entryCtx.voice, lane: entryCtx.lane }];
  const cursorTarget = targets.find((t) => t.partIndex === entryCtx.partIndex) ?? targets[0]!;
  return { measureIdx, beatPos, noteBeats: resolvedNoteBeats, duration, targets, cursorTarget, rhythmSlot };
}

type InsertKind = "grace-slash" | "grace-acciaccatura" | "rest" | "note";

/**
 * Percussion routing for an entered letter.
 *
 * Unpitched-percussion parts store hits as `kitNotes` naming a kit component,
 * never as pitches. Entering a pitch on one is wrong twice over: it renders at
 * a clef-derived line instead of the drum's mapped line, and playback sends the
 * raw chromatic number to the GM drum channel, where it sounds as whatever
 * percussion instrument happens to occupy it (a typed G becomes MIDI 67, High
 * Agogo) instead of the mapped drum. Resolving the component here routes
 * keyboard entry through the same percussion map the click path already uses.
 *
 * Returns null for pitched parts, which keep the normal pitch path.
 *
 * `explicitKitComponent` bypasses the letter→line mapping for gestures that
 * already name a drum directly, such as a MIDI pad transmitting a GM
 * percussion number.
 */
function resolvePercussionEntry(
  score: Score,
  partIndex: number,
  writtenPitch: Pitch,
  explicitKitComponent?: string | null,
): { kitComponent: string; previewStaffPosition: number } | null {
  const part = score.parts[partIndex];
  if (!part || !isPercussionPart(part)) return null;
  const kitComponent = explicitKitComponent ?? kitComponentForPitch(part, writtenPitch);
  if (!kitComponent || !part.kit?.[kitComponent]) return null;
  // Engine convention for kit noteheads: pos-from-top = 4 - MNX staffPosition.
  const previewStaffPosition = 4 - (part.kit[kitComponent]?.staffPosition ?? 0);
  return { kitComponent, previewStaffPosition };
}

/**
 * Kit routing for a performed MIDI number.
 *
 * Returns null for pitched parts, which take the normal pitch path. On a
 * percussion part the result always describes the pad: a matched component, or
 * `null` when the pad isn't in the kit at all.
 */
function percussionMidiRouting(
  score: Score,
  partIndex: number,
  midiNote: number,
): { kitComponent: string | null } | null {
  const part = score.parts[partIndex];
  if (!part || !isPercussionPart(part)) return null;
  return { kitComponent: kitComponentForMidiNumber(part, score.global?.sounds, midiNote) };
}

function insertKindFor(ctx: KeyboardHandlerContext): InsertKind {
  const ni = ctx.getNoteInput();
  if (ni.currentGraceType) {
    return ni.currentGraceType === "grace" ? "grace-slash" : "grace-acciaccatura";
  }
  return ni.isRest ? "rest" : "note";
}

/** Sequence index to write `t` into, creating the lane's sequence when absent. */
function targetSequenceIndex(draft: Score, t: EntryTarget, measureIndex: number): number {
  return t.lane ? prepareLaneSequence(draft, t.partIndex, measureIndex, t.lane) : t.voice;
}

function applyEntryToDraft(
  draft: Score,
  kind: InsertKind,
  pitch: Pitch,
  plan: InsertPlan,
  staffIdx: number,
  kitComponent?: string,
): void {
  for (const target of plan.targets) {
    const t = { ...target, voice: targetSequenceIndex(draft, target, plan.measureIdx) };
    if (plan.rhythmSlot?.tuplet) {
      mirrorTupletAt(draft, t, plan.measureIdx, plan.rhythmSlot.tuplet.container, plan.rhythmSlot.tuplet.startBeat);
    }
    if (kind === "grace-slash" || kind === "grace-acciaccatura") {
      addGraceNote(draft, {
        pitch,
        duration: plan.duration,
        measureIndex: plan.measureIdx,
        partIndex: t.partIndex,
        voice: t.voice,
        beatPosition: plan.beatPos,
        slash: kind === "grace-slash",
        ...(kitComponent ? { kitComponent } : {}),
      });
    } else if (kind === "rest") {
      addRest(draft, {
        duration: plan.duration,
        measureIndex: plan.measureIdx,
        partIndex: t.partIndex,
        voice: t.voice,
        beatPosition: plan.beatPos,
        staffNumber: staffIdx + 1,
      });
    } else {
      addNoteWithAutoTie(draft, {
        pitch,
        duration: plan.duration,
        measureIndex: plan.measureIdx,
        partIndex: t.partIndex,
        voice: t.voice,
        beatPosition: plan.beatPos,
        staffNumber: staffIdx + 1,
        ...(kitComponent ? { kitComponent } : {}),
      });
    }
  }
}

function consumeLockedRest(
  ctx: KeyboardHandlerContext,
  currentScore: Score,
  entryCtx: EntryContext,
  plan: InsertPlan,
): void {
  const resultScore = produce(currentScore, (draft) => {
    applyEntryToDraft(
      draft,
      "rest",
      { step: "C", octave: 4 },
      { ...plan, duration: plan.rhythmSlot!.duration },
      entryCtx.staffIdx,
    );
  });
  ctx.updateScore(resultScore, { start: plan.measureIdx, end: plan.measureIdx });
  const cursor = advanceCursorAfterEntry(
    resultScore,
    { measureIndex: plan.measureIdx, beatPosition: plan.beatPos, partIndex: entryCtx.partIndex },
    entryCtx.lane,
    durationToBeats(plan.rhythmSlot!.duration),
  );
  ctx.setCursor({ ...cursor, staffIndex: entryCtx.staffIdx });
}

function advanceAfterInsert(
  ctx: KeyboardHandlerContext,
  resultScore: Score,
  writtenPitch: Pitch,
  plan: InsertPlan,
  entryCtx: EntryContext,
): void {
  const ni = ctx.getNoteInput();
  const onset = { measureIndex: plan.measureIdx, beatPosition: plan.beatPos, partIndex: entryCtx.partIndex };
  // Chord mode holds the cursor on the new note so further pitches stack onto
  // it; Space or the right arrow moves on to the next chord.
  const pitched = !ni.isRest && !ni.currentGraceType;
  const holdForChord = ni.chordLock && pitched;
  const next = {
    ...(holdForChord
      ? onset
      : advanceCursorAfterEntry(resultScore, onset, entryCtx.lane, plan.noteBeats, !ni.currentGraceType)),
    staffIndex: entryCtx.staffIdx,
  };
  pendingChordAnchor =
    pitched && !holdForChord
      ? { onset: { ...onset, staffIndex: entryCtx.staffIdx }, after: next, voice: ni.currentVoice }
      : null;
  ctx.setLastPitch(writtenPitch);
  ctx.setCursor(next);
  clearExplicitAccidentalAfterPitchedEntry(ctx);
}

/**
 * The note most recently entered by an advancing keystroke, with the cursor
 * position that entry produced. Turning chord mode on while the cursor is
 * still there adopts that note as the chord being built, so "enter a note,
 * then press Q" and "press Q, then enter a note" both work. Consumed on use,
 * so re-enabling chord mode after stepping past a chord starts a new one.
 */
let pendingChordAnchor: { onset: CursorPosition; after: CursorPosition; voice: number } | null = null;

function samePosition(a: CursorPosition, b: CursorPosition): boolean {
  return (
    a.measureIndex === b.measureIndex &&
    a.partIndex === b.partIndex &&
    (a.staffIndex ?? 0) === (b.staffIndex ?? 0) &&
    Math.abs(a.beatPosition - b.beatPosition) < 1e-9
  );
}

/**
 * Report every note-input cursor change. Any move away from the position the
 * entry left drops the anchor for good, so moving away and back does not
 * reopen the earlier note.
 */
export function observeNoteInputCursor(cursor: CursorPosition | null): void {
  if (pendingChordAnchor && (!cursor || !samePosition(pendingChordAnchor.after, cursor))) {
    pendingChordAnchor = null;
  }
}

/** On entering chord mode, move the cursor back onto the note just entered, if the cursor hasn't moved since. */
export function adoptJustEnteredChord(ctx: KeyboardHandlerContext): void {
  const anchor = pendingChordAnchor;
  pendingChordAnchor = null;
  const ni = ctx.getNoteInput();
  const currentScore = ctx.getScore();
  const cursor = ni.cursorPosition;
  if (!anchor || !currentScore || !cursor) return;
  if (anchor.voice !== ni.currentVoice || !samePosition(anchor.after, cursor)) return;
  const entryCtx = buildEntryContext(ctx, currentScore);
  if (!findNoteAtCursorLoc(currentScore, entryCtx, anchor.onset.measureIndex, anchor.onset.beatPosition)) return;
  ctx.setCursor(anchor.onset);
}

function performInBoundsInsert(
  ctx: KeyboardHandlerContext,
  currentScore: Score,
  entryCtx: EntryContext,
  plan: InsertPlan,
  pitch: Pitch,
  writtenPitch: Pitch,
  percussion: { kitComponent: string; previewStaffPosition: number } | null,
): void {
  const ni = ctx.getNoteInput();
  emitOptimisticNoteInput({
    cursor: {
      measureIndex: plan.measureIdx,
      beatPosition: plan.beatPos,
      partIndex: entryCtx.partIndex,
      staffIndex: entryCtx.staffIdx,
    },
    staffPosition: percussion?.previewStaffPosition ?? staffPositionForPitch(writtenPitch, entryCtx.activeClef),
    duration: ni.currentDuration,
    accidental: percussion ? null : ni.currentAccidental,
    isRest: ni.isRest,
  });
  const kind = insertKindFor(ctx);
  try {
    const resultScore = produce(currentScore, (draft) => {
      applyEntryToDraft(draft, kind, pitch, plan, entryCtx.staffIdx, percussion?.kitComponent);
    });
    ctx.updateScore(resultScore, { start: plan.measureIdx, end: plan.measureIdx });
    advanceAfterInsert(ctx, resultScore, writtenPitch, plan, entryCtx);
  } catch (err) {
    console.error("Failed to add note:", err);
    toast.error("Note entry failed");
  }
}

function performFallbackInsert(
  ctx: KeyboardHandlerContext,
  currentScore: Score,
  entryCtx: EntryContext,
  plan: InsertPlan,
  pitch: Pitch,
  writtenPitch: Pitch,
  percussion: { kitComponent: string; previewStaffPosition: number } | null,
): void {
  const ni = ctx.getNoteInput();
  emitOptimisticNoteInput({
    cursor: {
      measureIndex: plan.measureIdx,
      beatPosition: plan.beatPos,
      partIndex: entryCtx.partIndex,
      staffIndex: entryCtx.staffIdx,
    },
    staffPosition: percussion?.previewStaffPosition ?? staffPositionForPitch(writtenPitch, entryCtx.activeClef),
    duration: ni.currentDuration,
    accidental: percussion ? null : ni.currentAccidental,
    isRest: ni.isRest,
  });

  let newScore = cloneScore(currentScore);
  let appendedMeasure = false;
  while (plan.measureIdx >= newScore.global.measures.length) {
    newScore = appendMeasure(newScore);
    appendedMeasure = true;
  }
  const fallbackAffectedMeasures = appendedMeasure
    ? undefined
    : { start: plan.measureIdx, end: Math.min(plan.measureIdx + 1, newScore.global.measures.length - 1) };

  const kind = insertKindFor(ctx);
  try {
    if (kind === "note") {
      let resultScore = newScore;
      for (const t of plan.targets) {
        resultScore = addNoteWithAutoTie(resultScore, {
          pitch,
          duration: plan.duration,
          measureIndex: plan.measureIdx,
          partIndex: t.partIndex,
          voice: targetSequenceIndex(resultScore, t, plan.measureIdx),
          beatPosition: plan.beatPos,
          staffNumber: entryCtx.staffIdx + 1,
          ...(percussion ? { kitComponent: percussion.kitComponent } : {}),
        });
      }
      wirePostEntrySlur(
        resultScore,
        plan.cursorTarget.partIndex,
        plan.cursorTarget.lane ?? plan.cursorTarget.voice,
        ctx,
      );
      ctx.updateScore(resultScore, fallbackAffectedMeasures);
      advanceAfterInsert(ctx, resultScore, writtenPitch, plan, entryCtx);
      return;
    }
    applyEntryToDraft(newScore, kind, pitch, plan, entryCtx.staffIdx, percussion?.kitComponent);
    ctx.updateScore(newScore, fallbackAffectedMeasures);
    wirePostEntrySlur(newScore, plan.cursorTarget.partIndex, plan.cursorTarget.lane ?? plan.cursorTarget.voice, ctx);
    advanceAfterInsert(ctx, newScore, writtenPitch, plan, entryCtx);
  } catch (err) {
    console.error("Failed to add note:", err);
    toast.error("Note entry failed");
  }
}

function insertPlannedPitch(
  ctx: KeyboardHandlerContext,
  currentScore: Score,
  entryCtx: EntryContext,
  plan: InsertPlan,
  pitch: Pitch,
  writtenPitch: Pitch,
  kitComponentOverride?: string | null,
): void {
  const ts = getActiveTimeSignature(currentScore, plan.measureIdx);
  const maxBeats = measureBeats(ts);
  const ni = ctx.getNoteInput();
  const percussion = resolvePercussionEntry(currentScore, entryCtx.partIndex, writtenPitch, kitComponentOverride);
  const inBounds =
    plan.measureIdx < currentScore.global.measures.length &&
    plan.beatPos + plan.noteBeats <= maxBeats + 1e-9 &&
    !ni.slurActive;

  if (inBounds) {
    performInBoundsInsert(ctx, currentScore, entryCtx, plan, pitch, writtenPitch, percussion);
    return;
  }
  performFallbackInsert(ctx, currentScore, entryCtx, plan, pitch, writtenPitch, percussion);
}

/** Enter a note by letter name. */
export function handleNoteEntry(step: string, isChord: boolean, ctx: KeyboardHandlerContext): void {
  const currentScore = ctx.getScore();
  if (!currentScore) return;
  const entryCtx = buildEntryContext(ctx, currentScore);

  if (isChord) {
    const target = resolveChordTarget(ctx, currentScore, entryCtx);
    // In chord mode an empty cursor position starts a new chord there; the
    // ordinary insert below then holds the cursor on it.
    if (target || !ctx.getNoteInput().chordLock) {
      const chordEntryCtx = target
        ? { ...entryCtx, cursorMeasure: target.measureIndex, cursorBeat: target.beatPos }
        : entryCtx;
      const { pitch, writtenPitch } = buildEntryPitch(step, ctx, currentScore, chordEntryCtx);
      tryChordEntry(ctx, currentScore, entryCtx, target, pitch, writtenPitch);
      return;
    }
  }

  const plan = planInsert(ctx, currentScore, entryCtx);
  if (!plan) return;
  if (plan.rhythmSlot?.isRest) {
    consumeLockedRest(ctx, currentScore, entryCtx, plan);
    return;
  }
  const plannedEntryCtx = {
    ...entryCtx,
    cursorMeasure: plan.measureIdx,
    cursorBeat: plan.beatPos,
    activeClef: resolveActiveClefForStaff(currentScore, entryCtx.partIndex, entryCtx.staffIdx, plan.measureIdx),
    ottavaShift: resolveOttavaShift(currentScore, entryCtx.partIndex, entryCtx.staffIdx, plan.measureIdx, plan.beatPos),
  };
  const { pitch, writtenPitch } = buildEntryPitch(step, ctx, currentScore, plannedEntryCtx);
  insertPlannedPitch(ctx, currentScore, plannedEntryCtx, plan, pitch, writtenPitch);
}

/** Enter the exact concert pitch received from a MIDI performance input. */
export function handleMidiNoteEntry(midiNote: number, ctx: KeyboardHandlerContext): void {
  const currentScore = ctx.getScore();
  if (!currentScore || !Number.isInteger(midiNote) || midiNote < 0 || midiNote > 127) return;
  const entryCtx = buildEntryContext(ctx, currentScore);
  const entryKeyFifths = resolveKeyAtMeasure(currentScore, entryCtx.cursorMeasure);
  const soundingPitch = midiNoteToPitch(midiNote, entryKeyFifths);
  // A drum pad names its instrument by GM percussion number, not by pitch. An
  // unmapped pad is dropped rather than notated as an arbitrary nearby drum:
  // there is no correct notation for it, and silently entering the wrong drum
  // is harder to notice than nothing happening.
  const routing = percussionMidiRouting(currentScore, entryCtx.partIndex, midiNote);
  if (routing && !routing.kitComponent) return;
  const kitComponent = routing?.kitComponent ?? null;

  if (ctx.getNoteInput().chordLock) {
    const target = resolveChordTarget(ctx, currentScore, entryCtx);
    if (target) {
      const writtenPitch = resolveWrittenPitchFromSounding(
        soundingPitch,
        currentScore,
        entryCtx.partIndex,
        entryKeyFifths,
        entryCtx.cursorMeasure,
        beatPositionToFraction(entryCtx.cursorBeat),
        ctx.getConfig().selectedScoreIndex,
      );
      tryChordEntry(ctx, currentScore, entryCtx, target, soundingPitch, writtenPitch, false, kitComponent);
      return;
    }
  }

  const plan = planInsert(ctx, currentScore, entryCtx);
  if (!plan) return;
  if (plan.rhythmSlot?.isRest) {
    consumeLockedRest(ctx, currentScore, entryCtx, plan);
    return;
  }
  const plannedKeyFifths = resolveKeyAtMeasure(currentScore, plan.measureIdx);
  const plannedSoundingPitch = midiNoteToPitch(midiNote, plannedKeyFifths);
  const writtenPitch = resolveWrittenPitchFromSounding(
    plannedSoundingPitch,
    currentScore,
    entryCtx.partIndex,
    plannedKeyFifths,
    plan.measureIdx,
    beatPositionToFraction(plan.beatPos),
    ctx.getConfig().selectedScoreIndex,
  );
  insertPlannedPitch(ctx, currentScore, entryCtx, plan, plannedSoundingPitch, writtenPitch, kitComponent);
}

/** Enter one released MIDI-key gesture as a single note or chord and advance once. */
export function handleMidiChordEntry(midiNotes: readonly number[], ctx: KeyboardHandlerContext): void {
  const notes = [...new Set(midiNotes)].filter((note) => Number.isInteger(note) && note >= 0 && note <= 127);
  if (notes.length === 0) return;
  if (notes.length === 1) {
    handleMidiNoteEntry(notes[0]!, ctx);
    return;
  }

  const initialScore = ctx.getScore();
  if (!initialScore) return;
  let workingScore = initialScore;
  let affectedMeasures: { start: number; end: number } | undefined;
  const initialInput = ctx.getNoteInput();
  const batchedInput = { ...initialInput };
  const batchedContext: KeyboardHandlerContext = {
    ...ctx,
    getScore: () => workingScore,
    getNoteInput: () => batchedInput,
    updateScore: (nextScore, affected) => {
      workingScore = nextScore;
      if (!affected) {
        affectedMeasures = undefined;
      } else if (affectedMeasures) {
        affectedMeasures = {
          start: Math.min(affectedMeasures.start, affected.start),
          end: Math.max(affectedMeasures.end, affected.end),
        };
      } else {
        affectedMeasures = affected;
      }
    },
    setCursor: (position) => {
      batchedInput.cursorPosition = position;
    },
    setLastPitch: (pitch) => {
      batchedInput.lastPitch = pitch;
    },
  };

  const ascendingNotes = notes.sort((a, b) => a - b);
  if (initialInput.chordLock) {
    // Chord mode: every pitch stacks at the held cursor, which stays put.
    for (const note of ascendingNotes) handleMidiNoteEntry(note, batchedContext);
  } else {
    handleMidiNoteEntry(ascendingNotes[0]!, batchedContext);
    stackMidiNotesOntoPreviousEvent(ascendingNotes.slice(1), batchedContext, () => workingScore);
  }

  if (workingScore !== initialScore) ctx.updateScore(workingScore, affectedMeasures);
  if (batchedInput.cursorPosition) ctx.setCursor(batchedInput.cursorPosition);
  if (batchedInput.lastPitch) ctx.setLastPitch(batchedInput.lastPitch);
}

function stackMidiNotesOntoPreviousEvent(
  midiNotes: readonly number[],
  ctx: KeyboardHandlerContext,
  getWorkingScore: () => Score,
): void {
  for (const note of midiNotes) {
    const workingScore = getWorkingScore();
    const entryCtx = buildEntryContext(ctx, workingScore);
    const keyFifths = resolveKeyAtMeasure(workingScore, entryCtx.cursorMeasure);
    const soundingPitch = midiNoteToPitch(note, keyFifths);
    const writtenPitch = resolveWrittenPitchFromSounding(
      soundingPitch,
      workingScore,
      entryCtx.partIndex,
      keyFifths,
      entryCtx.cursorMeasure,
      beatPositionToFraction(entryCtx.cursorBeat),
      ctx.getConfig().selectedScoreIndex,
    );
    const routing = percussionMidiRouting(workingScore, entryCtx.partIndex, note);
    if (routing && !routing.kitComponent) continue;
    tryChordEntry(
      ctx,
      workingScore,
      entryCtx,
      resolveChordTarget(ctx, workingScore, entryCtx),
      soundingPitch,
      writtenPitch,
      false,
      routing?.kitComponent ?? null,
    );
  }
}

/**
 * Leaving chord mode steps past the chord held at the cursor, so the next
 * plain entry starts a new chord instead of overwriting the one just built.
 */
export function stepPastHeldChord(ctx: KeyboardHandlerContext): void {
  const currentScore = ctx.getScore();
  const cursor = ctx.getNoteInput().cursorPosition;
  if (!currentScore || !cursor) return;
  const entryCtx = buildEntryContext(ctx, currentScore);
  if (!findNoteAtCursorLoc(currentScore, entryCtx, entryCtx.cursorMeasure, entryCtx.cursorBeat)) return;
  const next = advancePastEventAtCursor(currentScore, cursor, entryCtx.lane, 0);
  ctx.setCursor({ ...next, staffIndex: cursor.staffIndex ?? 0 });
}

/** Wire slur after note entry (connects start→end when two notes entered). */
function wirePostEntrySlur(
  scoreAfterEntry: Score,
  partIdx: number,
  voice: VoiceTarget,
  ctx: KeyboardHandlerContext,
): void {
  const ni = ctx.getNoteInput();
  if (!ni.slurActive) return;
  const loc = findLastNoteEvent(scoreAfterEntry, partIdx, voice);
  if (!loc || loc.sequenceIndex === undefined) return;
  const ev =
    scoreAfterEntry.parts[partIdx]?.measures[loc.measureIndex]?.sequences[loc.sequenceIndex]?.content[loc.eventIndex];
  if (!ev || ev.type !== "event" || !ev.id) return;

  const startId = ni.slurStartEventId;
  if (!startId) {
    ctx.setSlurStart(ev.id);
  } else {
    addSlur(scoreAfterEntry, {
      sourceEventId: startId,
      targetEventId: ev.id,
    });
    ctx.clearSlurStart();
  }
}

// Re-export `Octave` so callers continue to see it via this module if needed.
