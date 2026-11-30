import {
  paintMeasureSelectionOverlay,
  paintSelectionOverlay,
  type DisplayList,
  type SpatialIndex,
} from "@viritura/renderer";

export interface CanvasSelectionOverlay {
  displayList: DisplayList;
  spatialIndex?: SpatialIndex | null;
  selectedIds?: ReadonlySet<string>;
  selectionVoiceIndex?: number;
  displayListVersion?: number;
  measureSelection?: { startMeasure: number; endMeasure: number; startPart: number; endPart: number } | null;
}

export function paintCanvasSelection(ctx: CanvasRenderingContext2D, selection: CanvasSelectionOverlay): void {
  const { displayList, spatialIndex, selectedIds, selectionVoiceIndex, displayListVersion, measureSelection } =
    selection;
  if (measureSelection && displayList.measureBounds) {
    paintMeasureSelectionOverlay(
      ctx,
      displayList.measureBounds,
      measureSelection.startMeasure,
      measureSelection.endMeasure,
      measureSelection.startPart,
      measureSelection.endPart,
    );
  } else if (spatialIndex && selectedIds && selectedIds.size > 0) {
    paintSelectionOverlay(ctx, spatialIndex, selectedIds, displayList, displayListVersion, selectionVoiceIndex);
  }
}
