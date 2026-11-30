import { useCallback } from "react";
import { toast } from "sonner";
import { produce } from "../../score/scoreClone";
import { useSelectionStore } from "../../store/selectionStore";
import { useNoteInputStore } from "../../store/noteInputStore";
import { useDocumentStoreApi } from "../../store/DocumentContext";
import { applyPaletteTuplet, resolveTwoNoteTremoloSelection } from "../palette";
import { parseTupletRatio } from "../../commands/tupletCommands";
import { setMultiNoteTremolo, setMultiNoteTremoloMarks } from "../../commands/articulationCommands";
import { applyTremoloToSelection } from "../../radialMenu/applyToSelection";
import type { PalettePromptState, PaletteSelectionTransform, PaletteUpdateScore } from "./types";

interface PaletteRhythmActionOptions {
  active: boolean;
  selectedScoreIndex: number;
  store: ReturnType<typeof useDocumentStoreApi>;
  updateScore: PaletteUpdateScore;
  applySelectionScore: (transform: PaletteSelectionTransform) => void;
  openPrompt: (state: PalettePromptState) => void;
}

export function usePaletteRhythmActions({
  active,
  selectedScoreIndex,
  store,
  updateScore,
  applySelectionScore,
  openPrompt,
}: PaletteRhythmActionOptions) {
  const handleTremolo = useCallback(
    (marks: 1 | 2 | 3) => () =>
      applySelectionScore((score, selection) => applyTremoloToSelection(score, selection, marks, selectedScoreIndex)),
    [applySelectionScore, selectedScoreIndex],
  );

  const handleMultiNoteTremolo = useCallback(
    (marks: 1 | 2 | 3) => () => {
      const selection = useSelectionStore.getState().selection;
      const score = store.getState().score;
      if (!score || active) return;
      const locations = resolveTwoNoteTremoloSelection(selection, score);
      const firstLocation = locations[0];
      if (firstLocation?.tupletIndex !== undefined) {
        const container =
          score.parts[firstLocation.partIndex]?.measures[firstLocation.measureIndex]?.sequences[
            firstLocation.sequenceIndex
          ]?.content[firstLocation.tupletIndex];
        if (container?.type === "tremolo") {
          const nextScore = produce(score, (draft) => {
            setMultiNoteTremoloMarks(
              draft,
              firstLocation.partIndex,
              firstLocation.measureIndex,
              firstLocation.sequenceIndex,
              firstLocation.tupletIndex!,
              marks,
            );
          });
          if (nextScore !== score) updateScore(nextScore);
          return;
        }
      }
      if (locations.length !== 2) {
        toast.warning("Select two adjacent notes for a two-note tremolo");
        return;
      }
      const first = locations[0]!;
      const second = locations[1]!;
      if (
        first.partIndex !== second.partIndex ||
        first.measureIndex !== second.measureIndex ||
        first.sequenceIndex !== second.sequenceIndex
      ) {
        toast.warning("Select two adjacent notes in the same voice");
        return;
      }
      const nextScore = produce(score, (draft) => {
        setMultiNoteTremolo(
          draft,
          first.partIndex,
          first.measureIndex,
          first.sequenceIndex,
          first.eventIndex,
          second.eventIndex,
          marks,
        );
      });
      if (nextScore !== score) updateScore(nextScore);
    },
    [active, store, updateScore],
  );

  const handleTuplet = useCallback(
    (tupletNumber: number, outerMultiple: number) => () => {
      const score = store.getState().score;
      const selection = useSelectionStore.getState().selection;
      if (!score) return;
      const nextScore = applyPaletteTuplet(score, selection, useNoteInputStore.getState(), tupletNumber, outerMultiple);
      if (nextScore !== score) updateScore(nextScore);
    },
    [store, updateScore],
  );

  const handleCustomTuplet = useCallback(() => {
    openPrompt({
      open: true,
      title: "Tuplet ratio (notes:time)",
      initialValue: "3:2",
      type: "text",
      allowEmpty: false,
      onSubmit: (value) => {
        const ratio = parseTupletRatio(value);
        if (!ratio) {
          toast.warning("Enter different whole numbers from 1 to 32, such as 3:2");
          return false;
        }
        handleTuplet(ratio.inner, ratio.outer)();
      },
    });
  }, [handleTuplet, openPrompt]);

  return { handleTremolo, handleMultiNoteTremolo, handleTuplet, handleCustomTuplet };
}
