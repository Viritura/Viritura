import type { ScoreViewMode } from "@viritura/score-viewer";
import type { ScoreFitMode } from "./ScoreViewerControls";
import { readerFitModeAfterViewChange } from "./readerFit";

interface ViewModeChangeOptions {
  readonly nextViewMode: ScoreViewMode;
  readonly currentViewMode: ScoreViewMode;
  readonly fitMode: ScoreFitMode;
  readonly controlledViewMode?: ScoreViewMode;
  readonly controlledFitMode?: ScoreFitMode;
  readonly setUncontrolledViewMode: (viewMode: ScoreViewMode) => void;
  readonly setUncontrolledFitMode: (fitMode: ScoreFitMode) => void;
  readonly onViewModeChange?: (viewMode: ScoreViewMode) => void;
  readonly onFitModeChange?: (fitMode: ScoreFitMode) => void;
}

function clearFitForHorizon(args: ViewModeChangeOptions): void {
  const { nextViewMode, fitMode, controlledFitMode, setUncontrolledFitMode, onFitModeChange } = args;
  const unpaged = nextViewMode === "horizon";
  const continuousReader = nextViewMode === "reader-scroll";
  if ((!unpaged && !continuousReader) || fitMode === "none" || (unpaged && fitMode === "height")) return;
  if (continuousReader && fitMode === "width") return;
  if (controlledFitMode == null) setUncontrolledFitMode("none");
  onFitModeChange?.("none");
}

export function updateViewMode(args: ViewModeChangeOptions): void {
  const {
    nextViewMode,
    currentViewMode,
    fitMode,
    controlledViewMode,
    controlledFitMode,
    setUncontrolledViewMode,
    setUncontrolledFitMode,
    onViewModeChange,
    onFitModeChange,
  } = args;
  if (controlledViewMode == null) setUncontrolledViewMode(nextViewMode);
  const readerFitMode = readerFitModeAfterViewChange(currentViewMode, nextViewMode, fitMode);
  if (!readerFitMode) {
    clearFitForHorizon(args);
  } else if (readerFitMode !== fitMode) {
    if (controlledFitMode == null) setUncontrolledFitMode(readerFitMode);
    onFitModeChange?.(readerFitMode);
  }
  onViewModeChange?.(nextViewMode);
}
