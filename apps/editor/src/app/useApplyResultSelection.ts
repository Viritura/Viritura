import { useCallback } from "react";
import { useSelectionActions, type SelectionState } from "../store/selectionStore";

export function useApplyResultSelection(
  selectElement: (id: string) => void,
  selectRange: (start: string, end: string) => void,
): (next: SelectionState | null) => void {
  const { selectElements } = useSelectionActions();
  return useCallback(
    (next: SelectionState | null) => {
      if (next?.kind === "single") selectElement(next.elementId);
      else if (next?.kind === "range") selectRange(next.startElementId, next.endElementId);
      else if (next?.kind === "multi") selectElements(next.elementIds, next.measureAnchor, next.rhythmicRange);
    },
    [selectElement, selectRange, selectElements],
  );
}
