// Note-input click handler extracted from ScoreCanvas. Takes a click event
// (from the InputCursor) plus all the context it needs and mutates the score
// via the supplied actions. Kept as a plain function (no hook) — the
// component wraps it in a useCallback for stable identity.

import { toast } from "sonner";
import type { Clef, KeySignature, Pitch, Score } from "@viritura/core";
import { hasEventNoteheads, measureBeats, pitchToMidi } from "@viritura/core";
import type { DisplayList, SpatialIndex } from "@viritura/renderer";
import type { PlaybackActions } from "@viritura/playback";
import type { NoteInputClickInfo } from "../InputCursor";
import { partLocalStaffIndex } from "./hitTesting";
import type { CursorPosition, NoteInputState } from "../../store/noteInputStore";
import { computeSnappedBeat } from "../inputCursorHelpers";
import { pitchFromPosition, staffPositionFromY } from "../../input/pitchFromPosition";
import {
  isPercussionPart,
  kitComponentFromStaffPosition,
  kitComponentsAtStaffPosition,
  mnxStaffPositionFromPosFromTop,
  midiNumberForKitComponent,
} from "../../score/kitInput";
import {
  addNoteWithAutoTie,
  addSlur,
  addTie,
  addRest,
  addPitchToChord,
  addGraceNote,
  findLastNoteEvent,
  durationToBeats,
  sequenceContentBeats,
  getEffectiveTimeSignature,
  type AddNoteParams,
} from "../../commands/noteCommands";
import { resolveEntryPitch } from "../../commands/transposeCommands";
import { resolveDisplayKeyFifths, resolveDisplayTransposition } from "../../pitchContext";
import { beatPositionToFraction } from "../../app/timedAnnotationPosition";
import { prevailingAlterationAtPosition } from "../../commands/accidentalCommands";
import { advanceCursor, advanceCursorAfterEntry } from "../../commands/cursorCommands";
import {
  findCondensingStaff,
  getActiveLayoutId,
  resolveEditTargets,
  detectCondensingMode,
} from "../../score/condensingRouter";
import { cloneScore, produce } from "../../score/scoreClone";
import {
  createRhythmMarkingCopy,
  resolveRhythmEntry,
  writeRhythmNotes,
  type PositionedRhythmSlot,
} from "../../score/rhythmLock";
import { prepareLaneSequence, resolveVoiceTarget, type LaneRef } from "../../voiceLanes";
import { activePerformerPartIndex } from "../../score/performerActivePart";

export interface AddNoteAtClickArgs {
  info: NoteInputClickInfo;
  score: Score;
  noteInputState: NoteInputState;
  spatialIndex: SpatialIndex | null;
  displayList: DisplayList | null;
  selectedScoreIndex: number;
  updateScore: (score: Score) => void;
  setCursor: (cursor: CursorPosition) => void;
  setLastPitch: (pitch: Pitch) => void;
  setAccidental: (accidental: import("@viritura/core").AccidentalType | null) => void;
  setRhythmSource: (source: import("../../store/noteInputStore").RhythmSource | null) => void;
  setSlurStart: (eventId: string) => void;
  clearSlurStart: () => void;
  toggleSlur: () => void;
  playbackActions: Pick<PlaybackActions, "previewNote">;
}

function produceScoreMutation(score: Score, mutate: (draft: Score) => void): Score {
  return produce(score, (draft) => {
    mutate(draft as Score);
  });
}

function autoTieMayAppendMeasure(score: Score, params: AddNoteParams): boolean {
  if (params.measureIndex >= score.global.measures.length) return true;
  if (params.kitComponent) return false;

  let overflow =
    durationToBeats(params.duration) -
    (measureBeats(getEffectiveTimeSignature(score, params.measureIndex)) - params.beatPosition);
  let measureIndex = params.measureIndex + 1;
  while (overflow > 1e-9 && measureIndex < score.global.measures.length) {
    overflow -= measureBeats(getEffectiveTimeSignature(score, measureIndex));
    measureIndex++;
  }
  return overflow > 1e-9;
}

function addNoteWithAutoTieImmutable(score: Score, params: AddNoteParams): Score {
  if (autoTieMayAppendMeasure(score, params)) {
    return addNoteWithAutoTie(cloneScore(score), params);
  }
  return produceScoreMutation(score, (draft) => {
    addNoteWithAutoTie(draft, params);
  });
}

function addNotesWithAutoTieImmutable(score: Score, paramsList: AddNoteParams[]): Score {
  if (paramsList.some((params) => autoTieMayAppendMeasure(score, params))) {
    let next = cloneScore(score);
    for (const params of paramsList) {
      next = addNoteWithAutoTie(next, params);
    }
    return next;
  }
  return produceScoreMutation(score, (draft) => {
    for (const params of paramsList) {
      addNoteWithAutoTie(draft, params);
    }
  });
}

/**
 * Handle a click on the score surface while note input is active.
 * Determines the target staff/voice/measure/beat, resolves clef + key,
 * computes the pitch from the click Y, then mutates the score via the
 * appropriate add* command (note / rest / grace / chord pitch).
 *
 * Also routes through condensing-staff broadcast targets and previews the
 * note via the playback engine.
 */
// eslint-disable-next-line max-lines-per-function, max-statements, complexity -- click-to-edit pipeline: hit-test → staff/voice resolve → clef+key lookup → Y-to-pitch conversion → grace/chord/rest/note branch → condensed-staff broadcast targets → command dispatch → playback preview. Every step reads state produced by the previous one, so splitting forces a large args bundle to flow through each helper.
export function addNoteAtClick(args: AddNoteAtClickArgs): void {
  const {
    info,
    score,
    noteInputState,
    spatialIndex: si,
    displayList: dl,
    selectedScoreIndex,
    updateScore,
    setCursor,
    setLastPitch,
    setAccidental,
    setRhythmSource,
    setSlurStart,
    clearSlurStart,
    toggleSlur,
    playbackActions,
  } = args;

  if (!noteInputState.active) return;

  const clearExplicitAccidental = (): void => {
    if (!noteInputState.isRest && noteInputState.currentAccidental !== null) {
      setAccidental(null);
    }
  };

  const voice = noteInputState.currentVoice - 1; // 0-based voice within the staff

  // Determine partIndex from the clicked staff's Y position.
  // Match the staff Y against measure bounds to find which part it belongs to.
  let partIndex = 0;
  let clickedMbIsExpansion = false;
  // Global (system-wide) staff index of the matched measure-bounds row. Used to
  // recover the part-local staff number below — needed because both
  // `info.staff.index` and `MeasureBounds.staffIndex` count staves across the
  // whole system, while sequence `staff` properties are part-local.
  let clickedStaffIndexGlobal = info.staff.index ?? 0;
  if (dl?.measureBounds) {
    const staffY = info.staff.y;
    let bestDist = Infinity;
    for (const mb of dl.measureBounds) {
      const dist = Math.abs(mb.y - staffY);
      if (dist < bestDist) {
        bestDist = dist;
        partIndex = mb.partIndex;
        clickedStaffIndexGlobal = mb.staffIndex ?? clickedStaffIndexGlobal;
        clickedMbIsExpansion = !!mb.isExpansion;
      }
    }
    // Simpler fallback: use visual staff index as part index (works for non-grand-staff scores)
    if (bestDist === Infinity && info.staff.index !== undefined) {
      // In a full score, each visual staff typically maps to one part
      if (info.staff.index < score.parts.length) {
        partIndex = info.staff.index;
      }
    }
  } else if (info.staff.index !== undefined && info.staff.index < score.parts.length) {
    partIndex = info.staff.index;
  }

  // Resolve the PART-LOCAL staff number (1-based) of the clicked staff.
  // `clickedStaffIndexGlobal` is a system-wide visual staff counter; rank it
  // among only this part's own staves (from measureBounds) to get the local
  // number. A single-staff part therefore always resolves to staff 1 no matter
  // where it sits in the system — without this, the grand-staff sequence lookup
  // below filtered on the wrong (global) number, found nothing, and wrote the
  // note to a phantom new voice instead of replacing the measure's rest.
  let clickedStaffNumber = 1;
  if (dl?.measureBounds) {
    clickedStaffNumber = partLocalStaffIndex(dl.measureBounds, partIndex, clickedStaffIndexGlobal) + 1;
  }

  // The voice lane is resolved in the clicked measure once the snap below has
  // found it — a lane may sit in a different array slot in every bar.
  const lane: LaneRef = { lane: noteInputState.currentVoice, staff: clickedStaffNumber };

  // Build duration from note input state
  let duration: import("@viritura/core").Duration = {
    base: noteInputState.currentDuration,
    ...(noteInputState.dotCount > 0 ? { dots: noteInputState.dotCount } : {}),
  };
  let noteBeats = durationToBeats(duration);

  // Use shared snapping logic to determine measure and beat position
  let measureIndex = 0;
  let beatPosition = 0;

  if (si) {
    // Alt key overrides snap resolution to 16th notes
    const effectiveDuration = info.altKey
      ? ("16th" as typeof noteInputState.currentDuration)
      : noteInputState.currentDuration;
    const effectiveDots = info.altKey ? (0 as typeof noteInputState.dotCount) : noteInputState.dotCount;
    const snapped = computeSnappedBeat(
      info.scoreX,
      info.scoreY,
      score,
      si,
      lane,
      effectiveDuration,
      effectiveDots,
      dl,
      partIndex,
    );
    if (snapped) {
      measureIndex = snapped.measureIndex;
      beatPosition = snapped.beat;
    } else {
      // Fallback: find measure from spatial index
      const nearestId = si.hitTest(info.scoreX, info.scoreY) ?? si.findNearest(info.scoreX, info.scoreY, 50);
      if (nearestId) {
        const mMatch = nearestId.match(/m(\d+)/);
        if (mMatch) measureIndex = parseInt(mMatch[1]!, 10);
      }
    }
  }

  const isRestEntry = noteInputState.isRest;
  const pitchedEntry = !info.shiftKey && !isRestEntry && !noteInputState.currentGraceType;
  const markingCopy =
    pitchedEntry && noteInputState.rhythmSource
      ? createRhythmMarkingCopy(score, noteInputState.rhythmSource, noteInputState.rhythmCopyOptions)
      : undefined;
  let rhythmNote: PositionedRhythmSlot | undefined;
  let rhythmNotes: PositionedRhythmSlot[] = [];
  if (noteInputState.rhythmSource) {
    const resolved = resolveRhythmEntry(score, noteInputState.rhythmSource, measureIndex, beatPosition, pitchedEntry);
    if (
      resolved.kind !== "slot" &&
      (resolved.measureIndex !== measureIndex || resolved.beatPosition !== beatPosition)
    ) {
      setCursor({
        measureIndex: resolved.measureIndex,
        beatPosition: resolved.beatPosition,
        partIndex,
        staffIndex: clickedStaffNumber - 1,
      });
    }
    if (resolved.kind === "exhausted") {
      setRhythmSource(null);
      toast.info("Rhythm source ended; switched to manual entry");
      return;
    }
    if (resolved.kind === "not-at-boundary") {
      toast.info("Move the input cursor to a source rhythm boundary");
      return;
    }
    ({ measureIndex, beatPosition } = resolved);
    duration = { ...resolved.slot.duration };
    noteBeats = durationToBeats(duration);
    rhythmNote = { measureIndex, beatPosition, slot: resolved.slot };
    if (pitchedEntry && (resolved.slot.tuplet || resolved.continuations.length)) {
      rhythmNotes = [rhythmNote, ...resolved.continuations];
    }
  }

  // A switching performer's shared staff edits the part it plays in this bar.
  partIndex = activePerformerPartIndex(score, partIndex, measureIndex);
  const part = score.parts[partIndex];
  const clickedSequences = part?.measures[measureIndex]?.sequences ?? [];
  const seqIndex = resolveVoiceTarget(clickedSequences, lane) ?? clickedSequences.length;
  /** `score` with the lane's sequence created (named and hinted) if the bar lacks it. */
  const withLaneSequence = (base: Score): Score =>
    seqIndex < clickedSequences.length
      ? base
      : produceScoreMutation(base, (draft) => {
          prepareLaneSequence(draft, partIndex, measureIndex, lane);
        });

  // Resolve active clef for this measure and staff (walk backwards)
  let activeClef: Clef =
    clickedStaffNumber === 2
      ? { sign: "F", staffPosition: 2 } // default bass clef
      : { sign: "G", staffPosition: -2 }; // default treble clef
  if (part) {
    for (let m = measureIndex; m >= 0; m--) {
      const meas = part.measures[m];
      if (meas?.clefs && meas.clefs.length > 0) {
        // Find the clef for this specific staff number
        const staffClef = meas.clefs.find((c) => c.staff === clickedStaffNumber || c.staff == null);
        if (staffClef) {
          activeClef = staffClef.clef;
          break;
        }
      }
    }
  }

  // Resolve active key signature (walk backwards)
  let activeKey: KeySignature = { fifths: 0 };
  for (let m = measureIndex; m >= 0; m--) {
    const gm = score.global.measures[m];
    if (gm?.key) {
      activeKey = gm.key;
      break;
    }
  }

  // Convert accidental toolbar state to numeric override
  let accidentalOverride: number | undefined;
  if (noteInputState.currentAccidental === "sharp") accidentalOverride = 1;
  else if (noteInputState.currentAccidental === "flat") accidentalOverride = -1;
  else if (noteInputState.currentAccidental === "natural") accidentalOverride = 0;
  else if (noteInputState.currentAccidental === "double-sharp") accidentalOverride = 2;
  else if (noteInputState.currentAccidental === "double-flat") accidentalOverride = -2;

  // Compute pitch from click position
  const pitch = pitchFromPosition(
    info.scoreY,
    info.staff.y,
    info.staff.spatium,
    activeClef,
    {
      ...activeKey,
      fifths: resolveDisplayKeyFifths(
        activeKey.fifths,
        resolveDisplayTransposition(
          score,
          partIndex,
          measureIndex,
          beatPositionToFraction(beatPosition),
          selectedScoreIndex,
        ),
      ),
    },
    accidentalOverride,
  );

  // Percussion-input branch: if this part is an unpitched kit, the
  // clicked Y maps to a kit-component (not a pitch). We don't transpose,
  // and the playback preview uses the GM percussion key for that drum.
  const percussionPart = part && isPercussionPart(part) ? part : null;
  let kitComponentId: string | null = null;
  let clickedMnxPos: number | null = null;
  if (percussionPart) {
    const posFromTop = staffPositionFromY(info.scoreY, info.staff.y, info.staff.spatium);
    clickedMnxPos = mnxStaffPositionFromPosFromTop(posFromTop);
    kitComponentId = kitComponentFromStaffPosition(percussionPart, clickedMnxPos);
  }

  // The click gave us the WRITTEN pitch (visual position on the transposed
  // staff). `resolveEntryPitch` is the single source of truth (shared with the
  // keyboard entry path) for splitting that into the written pitch — used for
  // octave memory — and the sounding pitch MNX stores and previews. Skip
  // entirely for percussion parts (no pitch concept); they keep written ===
  // sounding so the kit-component placeholder pitch is preserved.
  let writtenPitch: Pitch = { ...pitch };
  if (!percussionPart) {
    let sounding = resolveEntryPitch(
      writtenPitch,
      score,
      partIndex,
      activeKey.fifths,
      measureIndex,
      beatPositionToFraction(beatPosition),
      selectedScoreIndex,
    ).sounding;
    if (noteInputState.currentAccidental === null) {
      const inheritedAlter = prevailingAlterationAtPosition(
        score,
        partIndex,
        measureIndex,
        beatPosition,
        sounding,
        sounding.alter ?? 0,
      );
      const soundingDelta = inheritedAlter - (sounding.alter ?? 0);
      if (soundingDelta !== 0) {
        const adjustedWrittenAlter = (writtenPitch.alter ?? 0) + soundingDelta;
        writtenPitch = { ...writtenPitch };
        if (adjustedWrittenAlter === 0) delete writtenPitch.alter;
        else writtenPitch.alter = adjustedWrittenAlter;
        sounding = resolveEntryPitch(
          writtenPitch,
          score,
          partIndex,
          activeKey.fifths,
          measureIndex,
          beatPositionToFraction(beatPosition),
          selectedScoreIndex,
        ).sounding;
      }
    }
    pitch.step = sounding.step;
    pitch.octave = sounding.octave;
    if (sounding.alter !== undefined) pitch.alter = sounding.alter;
    else delete pitch.alter;
  }

  // Play auditory feedback for the entered note. Percussion parts preview
  // the actual GM drum-key on channel 9 (via the part's kit + global.sounds
  // map) instead of the clicked pitch. Pitched parts preview the stored
  // sounding pitch directly, just like keyboard entry.
  if (!isRestEntry) {
    let previewMidi = pitchToMidi(pitch);
    if (percussionPart && kitComponentId) {
      const drumMidi = midiNumberForKitComponent(percussionPart, score.global.sounds, kitComponentId);
      if (drumMidi !== null) previewMidi = drumMidi;
    }
    playbackActions.previewNote(previewMidi, partIndex, 80, 400);
  }

  // Check if this partIndex is on a condensing staff.
  // When the click landed on an expansion (ghost) staff, the user intends
  // to edit that single source — bypass the broadcast routing entirely.
  const layoutId = getActiveLayoutId(score, selectedScoreIndex);
  const condensingStaff = clickedMbIsExpansion ? null : findCondensingStaff(score, layoutId, partIndex, measureIndex);

  try {
    let insertedChordPitch = false;
    const rememberPitch = (): void => {
      setLastPitch(writtenPitch);
      clearExplicitAccidental();
    };
    const lastRhythmNote = rhythmNotes.at(-1);
    if (lastRhythmNote && !percussionPart) {
      const newScore = produceScoreMutation(score, (draft) => {
        const effectiveMode = condensingStaff
          ? (noteInputState.condensingRouting ??
            detectCondensingMode(score, condensingStaff, measureIndex) ??
            undefined)
          : undefined;
        const targets = condensingStaff ? resolveEditTargets(effectiveMode, condensingStaff, voice) : null;
        for (const target of targets ?? [{ partIndex, voice: seqIndex }]) {
          writeRhythmNotes(
            draft,
            rhythmNotes,
            { pitch, partIndex: target.partIndex, staffNumber: clickedStaffNumber },
            (bar) => (targets ? target.voice : prepareLaneSequence(draft, partIndex, bar, lane)),
            targets ? target.voice : lane,
            markingCopy,
          );
        }
      });
      updateScore(newScore);
      markingCopy?.commit();
      setCursor(
        advanceCursor(
          score,
          {
            measureIndex: lastRhythmNote.measureIndex,
            beatPosition: lastRhythmNote.beatPosition,
            partIndex,
            staffIndex: clickedStaffNumber - 1,
          },
          lastRhythmNote.slot.realBeats,
        ),
      );
      rememberPitch();
      return;
    }
    // Commit the entry and move the cursor past it; `remember` also keeps the pitch for the next entry.
    const commitAndAdvance = (nextScore: Score, remember: boolean): void => {
      updateScore(nextScore);
      markingCopy?.commit();
      setCursor(
        advanceCursorAfterEntry(
          nextScore,
          { measureIndex, beatPosition, partIndex, staffIndex: clickedStaffNumber - 1 },
          lane,
          noteBeats,
          !noteInputState.currentGraceType,
        ),
      );
      if (remember) rememberPitch();
    };
    if (condensingStaff) {
      // Condensing staff: resolve edit targets based on routing mode.
      // Priority: explicit user routing > detected from current measure content.
      const effectiveMode =
        noteInputState.condensingRouting ?? detectCondensingMode(score, condensingStaff, measureIndex) ?? undefined;
      const targets = resolveEditTargets(effectiveMode, condensingStaff, voice);
      let newScore: Score;

      if (info.shiftKey) {
        // Chord entry on condensing staff: broadcast to all targets
        const chordTargets: {
          target: (typeof targets)[number];
          loc: NonNullable<ReturnType<typeof findLastNoteEvent>>;
        }[] = [];
        for (const target of targets) {
          const loc = findLastNoteEvent(score, target.partIndex, target.voice);
          if (loc) chordTargets.push({ target, loc });
        }
        newScore = produceScoreMutation(score, (draft) => {
          for (const { target, loc } of chordTargets) {
            addPitchToChord(draft, {
              pitch,
              measureIndex: loc.measureIndex,
              partIndex: target.partIndex,
              voice: target.voice,
              eventIndex: loc.eventIndex,
              kitComponent: kitComponentId ?? undefined,
            });
          }
        });
        if (chordTargets.length > 0) {
          insertedChordPitch = true;
        }
      } else if (isRestEntry) {
        newScore = produceScoreMutation(score, (draft) => {
          for (const target of targets) {
            addRest(draft, {
              duration,
              measureIndex,
              partIndex: target.partIndex,
              voice: target.voice,
              beatPosition,
              staffNumber: clickedStaffNumber,
            });
          }
        });
      } else if (noteInputState.currentGraceType) {
        newScore = produceScoreMutation(score, (draft) => {
          for (const target of targets) {
            addGraceNote(draft, {
              pitch,
              duration,
              measureIndex,
              partIndex: target.partIndex,
              voice: target.voice,
              beatPosition,
              slash: noteInputState.currentGraceType === "grace",
              kitComponent: kitComponentId ?? undefined,
            });
          }
        });
        updateScore(newScore);
        rememberPitch();
        return;
      } else {
        let resultScore = addNotesWithAutoTieImmutable(
          score,
          targets.map((target) => ({
            pitch,
            duration,
            measureIndex,
            partIndex: target.partIndex,
            voice: target.voice,
            beatPosition,
            staffNumber: clickedStaffNumber,
            kitComponent: kitComponentId ?? undefined,
          })),
        );
        if (markingCopy && rhythmNote) {
          const note = rhythmNote;
          resultScore = produceScoreMutation(resultScore, (draft) => {
            for (const target of targets) markingCopy.apply(draft, note, { ...target, lane: target.voice });
          });
        }
        commitAndAdvance(resultScore, true);
        return;
      }
      commitAndAdvance(newScore, insertedChordPitch);
      return;
    }

    // Click on an existing event at this beat (non-condensed): add the new pitch
    // to that event's chord instead of overwriting it — provided the event's
    // duration matches the current note-input duration. If duration mismatches,
    // no-op (conservative behavior; user can change duration and click again).
    // Shift+Click and rest/grace modes keep their existing behavior.
    if (!info.shiftKey && !isRestEntry && !noteInputState.currentGraceType) {
      const seq = score.parts[partIndex]?.measures[measureIndex]?.sequences[seqIndex];
      if (seq) {
        const ONSET_TOL = 0.005;
        let bp = 0;
        for (let i = 0; i < seq.content.length; i++) {
          const item = seq.content[i];
          if (!item) continue;
          if (item.type !== "event") {
            // Skip tuplets/tremolos for now (top-level events only).
            if (item.type === "tuplet" || item.type === "tremolo") {
              bp += durationToBeats(item.outer.duration) * item.outer.multiple;
            }
            continue;
          }
          const evBeats = durationToBeats(item.duration);
          if (Math.abs(bp - beatPosition) < ONSET_TOL) {
            // Percussion same-line cycling: when the clicked line hosts more
            // than one instrument (distinguished only by notehead) and a
            // kit-note already sits here, advance to the next instrument on
            // that line — so a side-stick sharing the snare line is reachable
            // by re-clicking, with no mode or pre-selection. Its notehead
            // follows automatically (notehead is a kit-component property).
            if (percussionPart && clickedMnxPos !== null && item.kitNotes && item.kitNotes.length === 1) {
              const sharing = kitComponentsAtStaffPosition(percussionPart, clickedMnxPos);
              const cur = item.kitNotes[0]!.kitComponent;
              if (sharing.length > 1 && sharing.includes(cur)) {
                const next = sharing[(sharing.indexOf(cur) + 1) % sharing.length]!;
                const newScore = produceScoreMutation(score, (draft) => {
                  const draftItem = draft.parts[partIndex]?.measures[measureIndex]?.sequences[seqIndex]?.content[i];
                  if (draftItem?.type === "event" && draftItem.kitNotes?.[0]) {
                    draftItem.kitNotes[0].kitComponent = next;
                  }
                });
                updateScore(newScore);
                if (!noteInputState.isRest) {
                  const drumMidi = midiNumberForKitComponent(percussionPart, score.global.sounds, next);
                  if (drumMidi !== null) playbackActions.previewNote(drumMidi, partIndex, 80, 400);
                }
                return;
              }
            }
            // Found an event at this exact beat. Percussion hits live in
            // `item.kitNotes` rather than `item.notes` — an occupied kit-note
            // beat must count as "not a rest" too, or a plain click on a
            // second drum at the same beat falls through to the default add
            // flow below and overwrites the first hit instead of layering
            // onto it (see addPitchToChord below for the merge itself).
            const isNote = !!(item.notes && item.notes.length > 0) || !!(item.kitNotes && item.kitNotes.length > 0);
            if (!isNote) break; // rest at this beat → fall through to default add flow
            const sameDur = item.duration.base === duration.base && (item.duration.dots ?? 0) === (duration.dots ?? 0);
            if (!sameDur) {
              // Duration mismatch — no-op rather than overwrite.
              return;
            }
            // Duration matches → add pitch to this chord (addPitchToChord
            // skips duplicates internally).
            const newScore = produceScoreMutation(score, (draft) => {
              addPitchToChord(draft, {
                pitch,
                measureIndex,
                partIndex,
                voice: seqIndex,
                eventIndex: i,
                kitComponent: kitComponentId ?? undefined,
              });
            });
            updateScore(newScore);
            rememberPitch();
            return;
          }
          if (bp > beatPosition + ONSET_TOL) break;
          bp += evBeats;
        }
      }
    }

    let newScore: Score;
    if (info.shiftKey) {
      // Shift+Click: add pitch to last entered event (chord entry)
      const loc = findLastNoteEvent(score, partIndex, lane);
      newScore = produceScoreMutation(score, (draft) => {
        if (!loc || loc.sequenceIndex === undefined) return;
        addPitchToChord(draft, {
          pitch,
          measureIndex: loc.measureIndex,
          partIndex,
          voice: loc.sequenceIndex,
          eventIndex: loc.eventIndex,
          kitComponent: kitComponentId ?? undefined,
        });
      });
      if (loc) {
        insertedChordPitch = true;
      }
    } else if (isRestEntry) {
      newScore = produceScoreMutation(withLaneSequence(score), (draft) => {
        addRest(draft, {
          duration,
          measureIndex,
          partIndex,
          voice: seqIndex,
          beatPosition,
          staffNumber: clickedStaffNumber,
        });
      });
    } else if (noteInputState.currentGraceType) {
      newScore = produceScoreMutation(withLaneSequence(score), (draft) => {
        addGraceNote(draft, {
          pitch,
          duration,
          measureIndex,
          partIndex,
          voice: seqIndex,
          beatPosition,
          slash: noteInputState.currentGraceType === "grace",
          kitComponent: kitComponentId ?? undefined,
        });
      });
      updateScore(newScore);
      rememberPitch();
      return;
    } else {
      let resultScore = addNoteWithAutoTieImmutable(withLaneSequence(score), {
        pitch,
        duration,
        measureIndex,
        partIndex,
        voice: seqIndex,
        beatPosition,
        staffNumber: clickedStaffNumber,
        kitComponent: kitComponentId ?? undefined,
      });

      if (noteInputState.tieActive) {
        resultScore = produceScoreMutation(resultScore, (draft) => {
          const seq = draft.parts[partIndex]?.measures[measureIndex]?.sequences[seqIndex];
          if (seq) {
            let position = 0;
            for (const [i, item] of seq.content.entries()) {
              if (item.type === "tuplet") {
                const innerBeats = durationToBeats(item.inner.duration) * item.inner.multiple;
                const scale = innerBeats > 0 ? sequenceContentBeats(item) / innerBeats : 1;
                let innerPosition = position;
                for (const [j, ev] of item.content.entries()) {
                  if (ev.type === "event" && Math.abs(innerPosition - beatPosition) < 1e-9) {
                    addTie(draft, {
                      partIndex,
                      measureIndex,
                      sequenceIndex: seqIndex,
                      tupletIndex: i,
                      eventIndex: j,
                      autoLaissezVibrer: true,
                    });
                    return;
                  }
                  innerPosition += sequenceContentBeats(ev) * scale;
                }
              } else if (item.type === "event" && Math.abs(position - beatPosition) < 1e-9) {
                addTie(draft, {
                  partIndex,
                  measureIndex,
                  sequenceIndex: seqIndex,
                  eventIndex: i,
                  autoLaissezVibrer: true,
                });
                return;
              }
              position += sequenceContentBeats(item);
            }
          }
        });
      }

      // Slur entry: two-step process (start → end)
      if (noteInputState.slurActive) {
        // Find the just-added event's ID — search inside tuplets too
        const seq = resultScore.parts[partIndex]?.measures[measureIndex]?.sequences[seqIndex];
        let newEventId: string | undefined;
        if (seq) {
          outer: for (let i = seq.content.length - 1; i >= 0; i--) {
            const item = seq.content[i];
            if (item && item.type === "tuplet") {
              for (let j = item.content.length - 1; j >= 0; j--) {
                const ev = item.content[j];
                if (ev && ev.type === "event" && hasEventNoteheads(ev) && ev.id) {
                  newEventId = ev.id;
                  break outer;
                }
              }
            } else if (item && item.type === "event" && hasEventNoteheads(item) && item.id) {
              newEventId = item.id;
              break;
            }
          }
        }

        if (newEventId) {
          if (noteInputState.slurStartEventId) {
            // Second note: complete the slur
            resultScore = produceScoreMutation(resultScore, (draft) => {
              addSlur(draft, {
                sourceEventId: noteInputState.slurStartEventId!,
                targetEventId: newEventId,
              });
            });
            clearSlurStart();
            toggleSlur(); // auto-deactivate slur mode
          } else {
            // First note: remember as slur start
            setSlurStart(newEventId);
          }
        }
      }

      if (markingCopy && rhythmNote) {
        const note = rhythmNote;
        resultScore = produceScoreMutation(resultScore, (draft) => {
          markingCopy.apply(draft, note, { partIndex, voice: seqIndex, lane });
        });
      }

      commitAndAdvance(resultScore, true);
      return;
    }
    commitAndAdvance(newScore, insertedChordPitch);
  } catch (err) {
    console.error("Failed to add note:", err);
    toast.error("Failed to add note");
  }
}
