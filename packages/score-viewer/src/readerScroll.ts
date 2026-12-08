import type { ScoreViewMode } from "./types";

export function readerHorizontalOverflow(viewMode: ScoreViewMode | undefined): "auto" | "hidden" {
  return viewMode === "reader-scroll" ? "hidden" : "auto";
}

export function readerHorizontalOffset(viewMode: ScoreViewMode | undefined, requested: number): number {
  return viewMode === "reader-scroll" ? 0 : Math.max(0, requested);
}
