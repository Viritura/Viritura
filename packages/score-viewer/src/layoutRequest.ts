import type { LayoutOptions } from "@viritura/score-engine";
import type { ScoreViewerOptions } from "./types";

export interface ResponsiveViewportSize {
  readonly width: number;
  readonly height: number;
}

/** Translate viewer presentation options into a score-engine layout request. */
export function layoutOptionsFor(options: ScoreViewerOptions, viewportSize?: ResponsiveViewportSize): LayoutOptions {
  const horizon = options.viewMode === "horizon";
  const continuousVertical = options.viewMode === "reader-scroll";
  const isReaderView = options.viewMode === "reader-page" || options.viewMode === "reader-spread" || continuousVertical;
  const responsive = isReaderView && viewportSize ? viewportSize : undefined;
  const columns = options.viewMode === "reader-spread" ? 2 : 1;
  const pageWidth = horizon
    ? 0
    : responsive
      ? Math.max(1, (responsive.width - (columns - 1) * (options.pageGap ?? 16)) / columns)
      : (options.pageWidth ?? 800);
  const defaultMargin = pageWidth * (15 / 210);
  const margins = options.pageMargins ?? {
    top: defaultMargin,
    right: defaultMargin,
    bottom: defaultMargin,
    left: defaultMargin,
  };
  // A horizon strip has no page, but explicit margins still position the ink.
  const useSetup = !horizon || options.pageMargins !== undefined;
  const pageHeight =
    (responsive ? Math.max(1, responsive.height) : undefined) ??
    options.pageHeight ??
    (options.pageWidth ?? 800) * (297 / 210);
  return {
    pageWidth,
    spatium: options.spatium ?? 7,
    scoreIndex: options.scoreIndex ?? 0,
    pageSetup: useSetup ? { height: pageHeight, margins: { ...margins } } : undefined,
    ...(continuousVertical ? { continuousVertical: true } : {}),
    ...(options.spacing ? { spacing: options.spacing } : {}),
  };
}
