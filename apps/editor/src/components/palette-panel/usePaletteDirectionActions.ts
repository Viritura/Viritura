import { useCallback } from "react";
import { produce } from "../../score/scoreClone";
import { useNoteInputStore } from "../../store/noteInputStore";
import { useDocumentStoreApi } from "../../store/DocumentContext";
import { toggleDynamic, type DynamicValue } from "../../commands/articulationCommands";
import { findLastNoteEvent } from "../../commands/noteCommands";
import { addDynamic, addDynamicExpression } from "../../radialMenu/radialMenuActions";
import { withSpannerStaff } from "../palette";
import { toggleNavigationMarker, type NavigationMarkerCommand } from "../../commands/navigationMarkers";
import type { PaletteSelectionTransform, PaletteSpannerMutator, PaletteUpdateScore } from "./types";

interface PaletteDirectionActionOptions {
  active: boolean;
  selectedScoreIndex: number;
  store: ReturnType<typeof useDocumentStoreApi>;
  updateScore: PaletteUpdateScore;
  applySelectionScore: (transform: PaletteSelectionTransform) => void;
  computeSpannerPositions: (mutate: PaletteSpannerMutator) => boolean;
}

export function usePaletteDirectionActions({
  active,
  selectedScoreIndex,
  store,
  updateScore,
  applySelectionScore,
  computeSpannerPositions,
}: PaletteDirectionActionOptions) {
  const handleDynamic = useCallback(
    (value: DynamicValue) => () => {
      if (!active) {
        applySelectionScore((score, selection) => addDynamic(score, selection, value, selectedScoreIndex));
        return;
      }
      const score = store.getState().score;
      const noteInput = useNoteInputStore.getState();
      if (!noteInput.active || !score) return;
      const partIndex = noteInput.cursorPosition?.partIndex ?? 0;
      const location = findLastNoteEvent(score, partIndex, {
        lane: noteInput.currentVoice,
        staff: (noteInput.cursorPosition?.staffIndex ?? 0) + 1,
      });
      const voice = location?.sequenceIndex;
      if (!location || voice === undefined) return;
      const nextScore = produce(score, (draft) => {
        toggleDynamic(draft, partIndex, location.measureIndex, voice, location.eventIndex, value);
      });
      if (nextScore !== score) updateScore(nextScore);
    },
    [active, applySelectionScore, selectedScoreIndex, store, updateScore],
  );

  const handleHairpin = useCallback(
    (type: "crescendo" | "decrescendo") => () =>
      applySelectionScore((score, selection) =>
        addDynamicExpression(
          score,
          selection,
          [{ type: type === "crescendo" ? "crescendo" : "diminuendo" }],
          selectedScoreIndex,
        ),
      ),
    [applySelectionScore, selectedScoreIndex],
  );

  const handleNavigationMarker = useCallback(
    (command: NavigationMarkerCommand) => () =>
      applySelectionScore((score, selection) => toggleNavigationMarker(score, selection, command)),
    [applySelectionScore],
  );

  const handleAddPedal = useCallback(
    (type: "sustain" | "sostenuto" | "una-corda") => () => {
      computeSpannerPositions((_draft, target, partMeasure, position, end) => {
        partMeasure.pedals = [...(partMeasure.pedals ?? []), withSpannerStaff(target, { type, position, end })];
      });
    },
    [computeSpannerPositions],
  );

  const handleAddOttava = useCallback(
    (value: number) => () => {
      computeSpannerPositions((_draft, target, partMeasure, position, end) => {
        partMeasure.ottavas = [...(partMeasure.ottavas ?? []), withSpannerStaff(target, { value, position, end })];
      });
    },
    [computeSpannerPositions],
  );

  return { handleDynamic, handleHairpin, handleNavigationMarker, handleAddPedal, handleAddOttava };
}
