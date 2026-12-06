import { getEventNoteheads, type BracketEnclosureSymbol, type Score } from "@viritura/core";
import { useCallback } from "react";
import type { SelectionState } from "../../store/selectionStore";
import { useViewStateStore } from "../../store/viewStateStore";
import { planSelectionWriteback } from "../../score/condensedWriteback";
import { getEventAtLocation } from "../../score/ElementPath";
import { produce } from "../../score/scoreClone";

interface NoteMarkingHandlerArgs {
  score: Score | null;
  selection: SelectionState;
  updateScore: (score: Score) => void;
}

export function useNoteMarkingHandler({ score, selection, updateScore }: NoteMarkingHandlerArgs) {
  const selectedScoreIndex = useViewStateStore((state) => state.selectedScoreIndex);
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
  return { setEnclosure };
}
