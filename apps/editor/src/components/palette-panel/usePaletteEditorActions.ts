import { useCallback } from "react";
import { toast } from "sonner";
import type { PartMeasure } from "@viritura/core";
import { produce } from "../../score/scoreClone";
import { useSelectionStore } from "../../store/selectionStore";
import { selectionSupports, EVENT_ACTION } from "../../store/selectionCapabilities";
import { resolveSpannerPositions } from "../palette";
import { useDocumentStoreApi } from "../../store/DocumentContext";
import type { PaletteEditorState, PaletteSelectionTransform, PaletteSpannerMutator, PaletteUpdateScore } from "./types";

interface PaletteEditorActionOptions {
  active: boolean;
  selectedScoreIndex: number;
  store: ReturnType<typeof useDocumentStoreApi>;
  updateScore: PaletteUpdateScore;
}

export function usePaletteEditorActions({
  active,
  selectedScoreIndex,
  store,
  updateScore,
}: PaletteEditorActionOptions) {
  const getEditorState = useCallback((): PaletteEditorState | null => {
    const score = store.getState().score;
    if (!score) return null;
    const selection = useSelectionStore.getState().selection;
    const elementId = selection.kind === "single" ? selection.elementId : null;
    return { score, elementId };
  }, [store]);

  const applySelectionScore = useCallback(
    (run: PaletteSelectionTransform) => {
      const selection = useSelectionStore.getState().selection;
      const score = store.getState().score;
      if (!score || !selectionSupports(EVENT_ACTION, selection) || active) {
        toast.warning(active ? "Finish note entry or select existing notes first" : "Select one or more notes first");
        return;
      }
      const nextScore = run(score, selection);
      if (nextScore) updateScore(nextScore);
      else toast.warning("That marking cannot be applied to the current selection");
    },
    [active, store, updateScore],
  );

  const computeSpannerPositions = useCallback(
    (onMutate: PaletteSpannerMutator): boolean => {
      const score = store.getState().score;
      const selection = useSelectionStore.getState().selection;
      if (!score) return false;
      const nextScore = produce(score, (draft) => {
        const positions = resolveSpannerPositions(draft, selection, selectedScoreIndex);
        if (!positions) return;
        positions.targets.forEach((target) => {
          const partMeasure: PartMeasure | undefined = draft.parts[target.partIndex]?.measures[target.measureIndex];
          if (partMeasure) onMutate(draft, target, partMeasure, positions.position, positions.end);
        });
      });
      if (nextScore !== score) {
        updateScore(nextScore);
        return true;
      }
      return false;
    },
    [selectedScoreIndex, store, updateScore],
  );

  return {
    getEditorState,
    applySelectionScore,
    computeSpannerPositions,
  };
}

export type PaletteEditorActions = ReturnType<typeof usePaletteEditorActions>;
