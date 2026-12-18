/**
 * Chord targets for stacked note entry: which existing event a stacked pitch
 * joins, and the highest pitch already sounding there on a condensed staff.
 */

import type { Pitch, Score } from "@viritura/core";
import { isRest, pitchToMidi } from "@viritura/core";
import { durationToBeats, sequenceContentBeats } from "../commands/noteCommands";
import { resolveVoiceTarget, sequenceAt } from "../voiceLanes";
import type { KeyboardHandlerContext, NoteEntryContext as EntryContext } from "./types";

export interface ChordTargetLoc {
  measureIndex: number;
  /** The lane's sequence in `measureIndex`, which may differ from the cursor bar's slot. */
  sequenceIndex: number;
  eventIndex: number;
  beatPos: number;
  beats: number;
}

function findChordTargetLoc(
  currentScore: Score,
  entryCtx: EntryContext,
  cursorMeasureIdx: number,
  cursorBeat: number,
): ChordTargetLoc | null {
  const laneIn = (m: number): number | undefined =>
    resolveVoiceTarget(currentScore.parts[entryCtx.partIndex]?.measures[m]?.sequences ?? [], entryCtx.lane);
  let loc: ChordTargetLoc | null = null;
  const cursorSeqIndex = laneIn(cursorMeasureIdx);
  const seq = sequenceAt(currentScore, entryCtx.partIndex, cursorMeasureIdx, entryCtx.lane);
  if (seq && cursorSeqIndex !== undefined) {
    let accBeats = 0;
    for (let i = 0; i < seq.content.length; i++) {
      const ev = seq.content[i];
      if (!ev || ev.type !== "event") continue;
      const evBeats = durationToBeats(ev.duration);
      if (accBeats >= cursorBeat + 1e-9) break;
      if (!isRest(ev))
        loc = {
          measureIndex: cursorMeasureIdx,
          sequenceIndex: cursorSeqIndex,
          eventIndex: i,
          beatPos: accBeats,
          beats: evBeats,
        };
      accBeats += evBeats;
    }
  }
  if (loc) return loc;
  for (let m = cursorMeasureIdx - 1; m >= 0; m--) {
    const sequenceIndex = laneIn(m);
    const prevSeq = sequenceAt(currentScore, entryCtx.partIndex, m, entryCtx.lane);
    if (!prevSeq || sequenceIndex === undefined) continue;
    let accBeats = 0;
    let last: ChordTargetLoc | null = null;
    for (let i = 0; i < prevSeq.content.length; i++) {
      const ev = prevSeq.content[i];
      if (!ev || ev.type !== "event") continue;
      const evBeats = durationToBeats(ev.duration);
      if (!isRest(ev)) last = { measureIndex: m, sequenceIndex, eventIndex: i, beatPos: accBeats, beats: evBeats };
      accBeats += evBeats;
    }
    if (last) return last;
  }
  return null;
}

/** The pitched top-level event starting exactly at the cursor, if any. */
export function findNoteAtCursorLoc(
  currentScore: Score,
  entryCtx: Pick<EntryContext, "partIndex" | "lane">,
  cursorMeasureIdx: number,
  cursorBeat: number,
): ChordTargetLoc | null {
  const sequences = currentScore.parts[entryCtx.partIndex]?.measures[cursorMeasureIdx]?.sequences ?? [];
  const sequenceIndex = resolveVoiceTarget(sequences, entryCtx.lane);
  const seq = sequenceAt(currentScore, entryCtx.partIndex, cursorMeasureIdx, entryCtx.lane);
  if (!seq || sequenceIndex === undefined) return null;
  let accBeats = 0;
  for (let i = 0; i < seq.content.length; i++) {
    const item = seq.content[i]!;
    if (accBeats > cursorBeat + 1e-9) break;
    if (item.type !== "event") {
      accBeats += sequenceContentBeats(item);
      continue;
    }
    const evBeats = durationToBeats(item.duration);
    if (Math.abs(accBeats - cursorBeat) < 1e-9) {
      return isRest(item)
        ? null
        : { measureIndex: cursorMeasureIdx, sequenceIndex, eventIndex: i, beatPos: accBeats, beats: evBeats };
    }
    accBeats += evBeats;
  }
  return null;
}

/**
 * The chord a stacked pitch joins. Chord mode (Q) holds the cursor on the
 * chord being built, so it targets the note at the cursor; a momentary Shift
 * stack follows an ordinary advancing entry, so it targets the preceding note.
 */
export function resolveChordTarget(
  ctx: KeyboardHandlerContext,
  currentScore: Score,
  entryCtx: EntryContext,
): ChordTargetLoc | null {
  const find = ctx.getNoteInput().chordLock ? findNoteAtCursorLoc : findChordTargetLoc;
  return find(currentScore, entryCtx, entryCtx.cursorMeasure, entryCtx.cursorBeat);
}

function updateHighestFromEvent(ev: { notes?: { pitch: Pitch }[] }, current: Pitch | null): Pitch | null {
  let highest = current;
  for (const n of ev.notes ?? []) {
    if (!highest || pitchToMidi(n.pitch) > pitchToMidi(highest)) {
      highest = n.pitch;
    }
  }
  return highest;
}

export function findHighestPitchAtLoc(
  currentScore: Score,
  sourcePartIndices: readonly number[],
  loc: ChordTargetLoc,
): Pitch | null {
  let highest: Pitch | null = null;
  for (const pi of sourcePartIndices) {
    const sseq = currentScore.parts[pi]?.measures[loc.measureIndex]?.sequences[0];
    if (!sseq) continue;
    let acc = 0;
    for (const ev of sseq.content) {
      if (ev.type !== "event") continue;
      const evBeats = durationToBeats(ev.duration);
      if (Math.abs(acc - loc.beatPos) < 1e-9 && Math.abs(evBeats - loc.beats) < 1e-9) {
        if (!isRest(ev)) highest = updateHighestFromEvent(ev, highest);
        break;
      }
      if (acc > loc.beatPos + 1e-9) break;
      acc += evBeats;
    }
  }
  return highest;
}
