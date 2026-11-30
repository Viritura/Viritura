import { useCallback } from "react";
import type { BreathMarkSymbol, FermataSymbol, OrnamentType } from "@viritura/core";
import {
  applyArpeggioToSelection,
  applyArticulationToSelection,
  applyBowDirectionToSelection,
  applyBreathMarkToSelection,
  applyFingeringToSelection,
  applyOrnamentToSelection,
  applyTrillToSelection,
} from "../../radialMenu/applyToSelection";
import { applyBreathFermata } from "../../radialMenu/radialMenuActions";
import { applyNoteMarkingToSelection, type NoteMarkingChange } from "../../radialMenu/noteMarkingSelection";
import { useDocumentStoreApi } from "../../store/DocumentContext";
import { useSelectionStore } from "../../store/selectionStore";
import type { BowDirection } from "@viritura/core";
import type { ArpeggioMarkKind, ArticulationType } from "../../commands/articulationCommands";
import type { PaletteSelectionTransform, PaletteUpdateScore } from "./types";

interface PaletteMarkingActionOptions {
  selectedScoreIndex: number;
  store: ReturnType<typeof useDocumentStoreApi>;
  updateScore: PaletteUpdateScore;
  applySelectionScore: (transform: PaletteSelectionTransform) => void;
}

export function usePaletteMarkingActions({
  selectedScoreIndex,
  store,
  updateScore,
  applySelectionScore,
}: PaletteMarkingActionOptions) {
  const handleArticulation = useCallback(
    (articulation: ArticulationType) => () =>
      applySelectionScore((score, selection) =>
        applyArticulationToSelection(score, selection, articulation, selectedScoreIndex),
      ),
    [applySelectionScore, selectedScoreIndex],
  );

  const handleNoteMarking = useCallback(
    (change: NoteMarkingChange) => () =>
      applySelectionScore((score, selection) =>
        applyNoteMarkingToSelection(score, selection, change, selectedScoreIndex),
      ),
    [applySelectionScore, selectedScoreIndex],
  );

  const handleBowDirection = useCallback(
    (direction: BowDirection["direction"]) => () =>
      applySelectionScore((score, selection) =>
        applyBowDirectionToSelection(score, selection, direction, selectedScoreIndex),
      ),
    [applySelectionScore, selectedScoreIndex],
  );

  const handleBreathMark = useCallback(
    (symbol: BreathMarkSymbol | undefined) => () =>
      applySelectionScore((score, selection) =>
        applyBreathMarkToSelection(score, selection, symbol, selectedScoreIndex),
      ),
    [applySelectionScore, selectedScoreIndex],
  );

  const handleFermata = useCallback(
    (shape: FermataSymbol) => () =>
      applySelectionScore((score, selection) =>
        applyBreathFermata(score, selection, { kind: "fermata", shape }, selectedScoreIndex),
      ),
    [applySelectionScore, selectedScoreIndex],
  );

  const handleLocalFermata = useCallback(
    () =>
      applySelectionScore((score, selection) =>
        applyBreathFermata(score, selection, { kind: "fermata", shape: "normal" }, selectedScoreIndex, true),
      ),
    [applySelectionScore, selectedScoreIndex],
  );

  const handleSetCaesura = useCallback(() => {
    const score = store.getState().score;
    const selection = useSelectionStore.getState().selection;
    if (!score) return;
    const nextScore = applyBreathFermata(score, selection, { kind: "caesura" }, selectedScoreIndex);
    if (nextScore) updateScore(nextScore);
  }, [selectedScoreIndex, store, updateScore]);

  const handleOrnament = useCallback(
    (ornament: string) => () =>
      applySelectionScore((score, selection) =>
        applyOrnamentToSelection(score, selection, ornament as OrnamentType, selectedScoreIndex),
      ),
    [applySelectionScore, selectedScoreIndex],
  );

  const handleArpeggio = useCallback(
    (kind: ArpeggioMarkKind) => () =>
      applySelectionScore((score, selection) => applyArpeggioToSelection(score, selection, kind, selectedScoreIndex)),
    [applySelectionScore, selectedScoreIndex],
  );

  const handleFingering = useCallback(
    (finger: number) => () =>
      applySelectionScore((score, selection) =>
        applyFingeringToSelection(score, selection, finger, selectedScoreIndex),
      ),
    [applySelectionScore, selectedScoreIndex],
  );

  const handleToggleTrill = useCallback(
    () => applySelectionScore((score, selection) => applyTrillToSelection(score, selection, selectedScoreIndex)),
    [applySelectionScore, selectedScoreIndex],
  );

  return {
    handleArticulation,
    handleNoteMarking,
    handleBowDirection,
    handleBreathMark,
    handleFermata,
    handleLocalFermata,
    handleSetCaesura,
    handleOrnament,
    handleArpeggio,
    handleFingering,
    handleToggleTrill,
  };
}
