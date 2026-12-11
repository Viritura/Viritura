import type { ScoreViewerOptions } from "./types";

function readerSpreadPageGapChanged(previous: ScoreViewerOptions, next: ScoreViewerOptions): boolean {
  return next.viewMode === "reader-spread" && (previous.pageGap ?? 16) !== (next.pageGap ?? 16);
}

function pageMarginsChanged(previous: ScoreViewerOptions, next: ScoreViewerOptions): boolean {
  return (
    previous.pageMargins?.top !== next.pageMargins?.top ||
    previous.pageMargins?.right !== next.pageMargins?.right ||
    previous.pageMargins?.bottom !== next.pageMargins?.bottom ||
    previous.pageMargins?.left !== next.pageMargins?.left
  );
}

export function needsLayout(previous: ScoreViewerOptions, next: ScoreViewerOptions): boolean {
  return (
    previous.viewMode !== next.viewMode ||
    previous.pageWidth !== next.pageWidth ||
    previous.pageHeight !== next.pageHeight ||
    pageMarginsChanged(previous, next) ||
    previous.spatium !== next.spatium ||
    previous.scoreIndex !== next.scoreIndex ||
    previous.useWorker !== next.useWorker ||
    previous.engine !== next.engine ||
    readerSpreadPageGapChanged(previous, next) ||
    previous.spacing?.quarterNote !== next.spacing?.quarterNote ||
    previous.spacing?.systems !== next.spacing?.systems
  );
}

export function needsArrangement(previous: ScoreViewerOptions, next: ScoreViewerOptions): boolean {
  return (
    previous.zoom !== next.zoom ||
    previous.pageGap !== next.pageGap ||
    previous.pagesPerRow !== next.pagesPerRow ||
    previous.spreadFirstPage !== next.spreadFirstPage ||
    previous.ink !== next.ink ||
    previous.pageBackground !== next.pageBackground ||
    previous.contentAlign !== next.contentAlign ||
    previous.coverPage !== next.coverPage
  );
}
