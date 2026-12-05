import type { Score } from "@viritura/core";
import type { SelectionState } from "../../store/selectionStore";

export function selectionMeasureAnchor(selection: SelectionState) {
  return selection.kind === "single" || selection.kind === "range" ? selection.measureAnchor : undefined;
}

export function selectedPartIndex(selection: SelectionState): number | undefined {
  if (selection.kind !== "measure") return selectionMeasureAnchor(selection)?.partIndex;
  return Math.min(selection.startPartIndex, selection.endPartIndex);
}

export function staffDisplayLabel(
  score: Score | null,
  partIndex: number,
  staff: number | undefined,
  fallbackStaff?: number,
): string | undefined {
  if (staff === undefined) return undefined;
  const part = score?.parts[partIndex];
  if ((part?.staves ?? 1) > 1) return `${part?.name || `Part ${partIndex + 1}`}, staff ${staff}`;
  return part?.name || `Staff ${fallbackStaff ?? staff}`;
}
