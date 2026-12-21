import { useCallback, useMemo } from "react";
import { useStore } from "zustand";
import { toast } from "sonner";
import type { Score } from "@viritura/core";
import type { DocumentStore } from "../store/documentStore";
import { useSelectionStore, type SelectionState } from "../store/selectionStore";
import type { BarChangeResult } from "./barChanges";
import {
  instrumentChangeMenuState,
  removeSelectedBarInstrumentChange,
  switchSelectedBarInstrument,
} from "./changeMenu";

interface Args {
  store: DocumentStore;
  selection: SelectionState;
  updateScore: (score: Score) => void;
}

/** Instrument-change submenu state for the current selection, and its commands. */
export function useBarInstrumentChangeMenu({ store, selection, updateScore }: Args) {
  const score = useStore(store, (state) => state.workingScore ?? state.score);
  const instrumentChange = useMemo(() => instrumentChangeMenuState(score, selection), [score, selection]);

  const apply = useCallback(
    (change: (score: Score | null, selection: SelectionState) => BarChangeResult | null) => {
      const document = store.getState();
      const result = change(document.workingScore ?? document.score, useSelectionStore.getState().selection);
      if (!result) return;
      if (result.error) toast.error(result.error);
      else updateScore(result.score);
    },
    [store, updateScore],
  );
  const handleSwitchBarInstrument = useCallback(
    (partIndex: number) => apply((latest, current) => switchSelectedBarInstrument(latest, current, partIndex)),
    [apply],
  );
  const handleRemoveBarInstrumentChange = useCallback(() => apply(removeSelectedBarInstrumentChange), [apply]);

  return { instrumentChange, handleSwitchBarInstrument, handleRemoveBarInstrumentChange };
}
