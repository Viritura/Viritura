import { useCallback } from "react";
import { getEventNoteheads, type Score } from "@viritura/core";
import { toast } from "sonner";
import { noteInputActions } from "../../store/noteInputStore";
import { useSelectionStore } from "../../store/selectionStore";
import { useDebugSettingsStore } from "../../store/debugSettingsStore";
import { resolveCondensedSelectionEvents, resolveCondensedSelectionNotes } from "../../score/condensedWriteback";
import { groupEventsByVoice } from "../../store/selectionUtils";
import { getEventAtLocation, type EventLocation } from "../../score/ElementPath";
import { produce } from "../../score/scoreClone";
import {
  addTie,
  addSlur,
  findForwardSlurTargetId,
  generateEventId,
  generateNoteId,
  removeTies,
} from "../../commands/noteCommands";
import { addGlissando, resolveGlissandoSelectionEvents, type GlissandoKind } from "../../commands/glissandoCommands";
import type { PaletteDocumentStore, PaletteUpdateScore } from "./types";

interface PaletteConnectionActionOptions {
  active: boolean;
  selectedScoreIndex: number;
  store: PaletteDocumentStore;
  updateScore: PaletteUpdateScore;
}

function selectedNoteheads(score: Score, targets: readonly EventLocation[]) {
  return targets.flatMap((location) => {
    const event = getEventAtLocation(score, location);
    if (event?.type !== "event") return [];
    const notes = getEventNoteheads(event);
    return location.noteIndex === undefined ? notes : notes.slice(location.noteIndex, location.noteIndex + 1);
  });
}

export function usePaletteConnectionActions({
  active,
  selectedScoreIndex,
  store,
  updateScore,
}: PaletteConnectionActionOptions) {
  const handleTieClick = useCallback(() => {
    if (active) {
      noteInputActions.toggleTie();
      return;
    }
    const selection = useSelectionStore.getState().selection;
    const score = store.getState().score;
    if (!score) return;
    // Apply the tie toggle uniformly across every event covered by the selection.
    const events = resolveCondensedSelectionNotes(score, selection, selectedScoreIndex);
    if (events.length === 0) return;
    if (useDebugSettingsStore.getState().hitboxOverlay) {
      console.log(
        "[Viritura tie debug] Palette action JSON\n" +
          JSON.stringify(
            {
              selectedScoreIndex,
              selection,
              events: events.map((location) => {
                const sequence =
                  score.parts[location.partIndex]?.measures[location.measureIndex]?.sequences[location.sequenceIndex];
                const event = getEventAtLocation(score, location);
                return {
                  location,
                  sequence: sequence
                    ? { staff: sequence.staff, voice: sequence.voice, directionHint: sequence.directionHint }
                    : null,
                  event:
                    event?.type === "event"
                      ? {
                          id: event.id,
                          stemDirection: event.stemDirection,
                          notes: event.notes?.map((note) => ({ pitch: note.pitch, ties: note.ties })),
                        }
                      : null,
                };
              }),
            },
            null,
            2,
          ),
      );
    }
    const nextScore = produce(score, (draft) => {
      const tieables: EventLocation[] = [];
      let anyUntied = false;
      for (const location of events) {
        const notes = selectedNoteheads(draft, [location]);
        if (notes.length === 0) continue;
        tieables.push(location);
        if (notes.some((note) => !note.ties?.some((tie) => !tie.lv))) anyUntied = true;
      }
      if (tieables.length === 0) return;
      for (const location of tieables) {
        const tieArgs = {
          partIndex: location.partIndex,
          measureIndex: location.measureIndex,
          sequenceIndex: location.sequenceIndex,
          eventIndex: location.eventIndex,
          tupletIndex: location.tupletIndex,
          noteIndex: location.noteIndex,
        };
        if (anyUntied) addTie(draft, tieArgs);
        else removeTies(draft, tieArgs);
      }
    });
    if (nextScore !== score) updateScore(nextScore);
  }, [active, selectedScoreIndex, store, updateScore]);

  const handleSlurClick = useCallback(() => {
    if (active) {
      noteInputActions.toggleSlur();
      return;
    }
    const selection = useSelectionStore.getState().selection;
    const score = store.getState().score;
    if (!score) return;
    const events = resolveCondensedSelectionEvents(score, selection, selectedScoreIndex);
    if (events.length === 0) return;
    if (selection.kind !== "single") {
      // Slurs cannot cross voices, so a multi-selection creates one span per voice.
      const nextScore = produce(score, (draft) => {
        for (const group of groupEventsByVoice(events)) {
          if (group.length < 2) continue;
          const first = group[0];
          const last = group[group.length - 1];
          if (!first || !last) continue;
          const source = getEventAtLocation(draft, first);
          const target = getEventAtLocation(draft, last);
          if (source?.type !== "event" || target?.type !== "event") continue;
          if (!source.id) source.id = generateEventId();
          if (!target.id) target.id = generateEventId();
          addSlur(draft, { sourceEventId: source.id, targetEventId: target.id });
        }
      });
      if (nextScore !== score) updateScore(nextScore);
      return;
    }
    const nextScore = produce(score, (draft) => {
      const shouldRemove = events.every((location) => {
        const event = getEventAtLocation(draft, location);
        return event?.type === "event" && !!event.slurs?.length;
      });
      for (const location of events) {
        const event = getEventAtLocation(draft, location);
        if (!event || event.type !== "event") continue;
        if (shouldRemove) {
          delete event.slurs;
          continue;
        }
        const targetId = findForwardSlurTargetId(draft, location);
        if (!targetId) continue;
        if (!event.id) event.id = generateEventId();
        addSlur(draft, { sourceEventId: event.id, targetEventId: targetId });
      }
    });
    if (nextScore !== score) updateScore(nextScore);
  }, [active, selectedScoreIndex, store, updateScore]);

  const handleGlissandoClick = useCallback(
    (kind: GlissandoKind) => {
      if (active) {
        toast.error("Finish note input before adding a glissando or portamento.");
        return;
      }
      const score = store.getState().score;
      const selection = useSelectionStore.getState().selection;
      if (!score) return;
      try {
        const events = resolveGlissandoSelectionEvents(score, selection, selectedScoreIndex);
        if (events.length !== 2) {
          toast.error("Select exactly two notes or chords for this line.");
          return;
        }
        const nextScore = produce(score, (draft) => {
          const source = getEventAtLocation(draft, events[0]!);
          const target = getEventAtLocation(draft, events[1]!);
          if (source?.type !== "event" || target?.type !== "event") {
            throw new Error("Both endpoints must be notes or chords.");
          }
          if (!source.id) source.id = generateEventId();
          if (!target.id) target.id = generateEventId();
          addGlissando(draft, {
            sourceEventId: source.id,
            targetEventId: target.id,
            kind,
            text: kind === "portamento" ? "port." : "gliss.",
          });
        });
        if (nextScore !== score) updateScore(nextScore);
      } catch (error: unknown) {
        toast.error(error instanceof Error ? error.message : "Unable to add the line.");
      }
    },
    [active, selectedScoreIndex, store, updateScore],
  );

  const handleLvTie = useCallback(() => {
    const selection = useSelectionStore.getState().selection;
    const score = store.getState().score;
    if (!score) return;
    const targets = resolveCondensedSelectionNotes(score, selection, selectedScoreIndex);
    if (selectedNoteheads(score, targets).length === 0) {
      toast.error("Select a note or chord before adding a laissez vibrer tie.");
      return;
    }
    const nextScore = produce(score, (draft) => {
      const notes = selectedNoteheads(draft, targets);
      const hasLv = notes.every((note) => note.ties?.some((tie) => tie.lv));
      for (const note of notes) {
        if (hasLv) {
          if (note.ties) {
            note.ties = note.ties.filter((tie) => !tie.lv);
            if (note.ties.length === 0) delete note.ties;
          }
        } else {
          note.id ??= generateNoteId();
          note.ties = [{ lv: true }];
        }
      }
    });
    if (nextScore !== score) updateScore(nextScore);
  }, [selectedScoreIndex, store, updateScore]);

  return { handleTieClick, handleSlurClick, handleGlissandoClick, handleLvTie };
}
