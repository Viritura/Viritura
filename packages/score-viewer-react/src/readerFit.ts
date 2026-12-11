import type { ScoreViewMode } from "@viritura/score-viewer";

export type ReaderFitMode = "page" | "width";

export function initialReaderFitMode(
  viewMode: ScoreViewMode,
  providedFitMode: "none" | "width" | "page" | "height" | undefined,
): "none" | "width" | "page" | "height" {
  return providedFitMode ?? defaultReaderFitMode(viewMode) ?? "none";
}

export function defaultReaderFitMode(viewMode: ScoreViewMode): ReaderFitMode | undefined {
  if (viewMode === "reader-scroll") return "width";
  if (viewMode === "reader-page" || viewMode === "reader-spread") return "page";
  return undefined;
}

export function readerFitModeAfterViewChange(
  currentViewMode: ScoreViewMode,
  nextViewMode: ScoreViewMode,
  currentFitMode: "none" | "width" | "page" | "height",
): ReaderFitMode | undefined {
  const nextFitMode = defaultReaderFitMode(nextViewMode);
  if (!nextFitMode) return undefined;
  if (currentFitMode === "none" || currentFitMode === defaultReaderFitMode(currentViewMode)) return nextFitMode;
  return undefined;
}
