import {
  getEventNoteheads,
  patch,
  type BracketEnclosureSymbol,
  type Score,
  type ScorePatch,
  type SlideInType,
  type SlideOutType,
} from "@viritura/core";
import { useCallback } from "react";
import type { SelectionState } from "../../store/selectionStore";
import { useViewStateStore } from "../../store/viewStateStore";
import { planSelectionWriteback } from "../../score/condensedWriteback";
import { getEventAtLocation } from "../../score/ElementPath";
import { produce } from "../../score/scoreClone";

interface NoteMarkingHandlerArgs {
  score: Score | null;
  selection: SelectionState;
  commitPatches: (patches: readonly ScorePatch[]) => void;
  updateScore: (score: Score) => void;
}

export function useNoteMarkingHandler({ score, selection, commitPatches, updateScore }: NoteMarkingHandlerArgs) {
  const selectedScoreIndex = useViewStateStore((state) => state.selectedScoreIndex);
  const update = useCallback(
    (key: "slideIn" | "slideOut", type: SlideInType | SlideOutType | undefined) => {
      if (!score) return;
      const patches: ScorePatch[] = [];
      for (const target of planSelectionWriteback(score, selection, selectedScoreIndex).sourceNotes) {
        const event = getEventAtLocation(score, target);
        const note =
          event?.type === "event" && target.noteIndex !== undefined ? event.notes?.[target.noteIndex] : undefined;
        const partId = score.parts[target.partIndex]?.id;
        if (event?.type !== "event" || !event.id || !note?.id || !partId) continue;
        const current = note.markings?.[key];
        if (current?.type === type) continue;
        const value = type === undefined ? undefined : { ...current, type };
        const locator = {
          sequencePath: { partId, measureIndex: target.measureIndex, voice: target.sequenceIndex },
          eventId: event.id,
        };
        patches.push(patch.setNoteMarking(locator, note.id, key, value));
      }
      if (patches.length > 0) commitPatches(patches);
    },
    [score, selection, selectedScoreIndex, commitPatches],
  );

  const setSlideIn = useCallback((type: SlideInType | undefined) => update("slideIn", type), [update]);
  const setSlideOut = useCallback((type: SlideOutType | undefined) => update("slideOut", type), [update]);
  const setEnclosure = useCallback(
    (symbol: BracketEnclosureSymbol | undefined) => {
      if (!score) return;
      const sourceNotes = planSelectionWriteback(score, selection, selectedScoreIndex).sourceNotes;
      if (sourceNotes.length === 0) return;
      const nextScore = produce(score, (draft) => {
        for (const target of sourceNotes) {
          const event = getEventAtLocation(draft, target);
          if (event?.type !== "event") continue;
          for (const [noteIndex, notehead] of getEventNoteheads(event).entries()) {
            if (target.noteIndex !== undefined && target.noteIndex !== noteIndex) continue;
            if (notehead.markings?.enclosure?.symbol === symbol) continue;
            if (symbol) {
              (notehead.markings ??= {}).enclosure = { symbol };
            } else if (notehead.markings?.enclosure) {
              delete notehead.markings.enclosure;
              if (Object.keys(notehead.markings).length === 0) delete notehead.markings;
            }
          }
        }
      });
      if (nextScore !== score) updateScore(nextScore);
    },
    [score, selection, selectedScoreIndex, updateScore],
  );
  return { setSlideIn, setSlideOut, setEnclosure };
}
