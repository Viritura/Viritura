/**
 * @viritura/renderer — Canvas 2D score renderer.
 */

export { ScoreRenderer } from "./ScoreRenderer";
export { renderScore } from "./renderScore";
export { paintDisplayList, paintCommand, loadMusicFont } from "./displayListPainter";
export { hasEraseRect, paintInkCommands, raiseStaffEraseFrames } from "./inkMask";
export { composeCommandBounds, renderCommandBounds } from "./renderCommandBounds";
export type { FontLoadResult, LoadMusicFontOptions } from "./displayListPainter";
export { markPerformance, measurePerformance } from "./performanceTimeline";
export {
  afterNextPaint,
  beginEditPresentation,
  whenEditsPresented,
  whenPresentedAndIdle,
  trackDeferredWork,
} from "./editPresentation";
export { canvasFontFamily, canvasTextFont, TEXT_FONT_FAMILY } from "./textFont";
export {
  decodeBinaryDisplayList,
  paintBinaryDisplayList,
  getBinaryDisplayListDimensions,
  getBinaryDisplayListPages,
  getBinaryDisplayListBboxes,
} from "./binaryDisplayList";
export { decodeFrame, decodePatchFrame, PatchReconstructor } from "./patchFrame";
export type { DecodedFrame, PatchFrame, Placement } from "./patchFrame";
export { GlyphAtlas, COMMON_GLYPHS } from "./glyphAtlas";
export type { GlyphAtlasConfig } from "./glyphAtlas";
export { splitCommandsByPage } from "./pageCommandSplit";
export { readerSpreadOffset, readerSpreadPageX } from "./readerSpread";
export {
  SpatialIndex,
  paintSelectionOverlay,
  paintMeasureSelectionOverlay,
  paintHitboxDebug,
  paintHitboxDebugLegend,
  getElementType,
  hitTestSpannerHandle,
  paintSpannerDragPreview,
} from "./hitTest";
export { getHitboxDebugKind, HITBOX_DEBUG_STYLES } from "./hitboxDebug";
export { commandsForElement, commandsForExactElement, paintElementHighlight } from "./selectionHighlight";
export type { HitboxDebugBounds, HitboxDebugKind, HitboxDebugOptions } from "./hitboxDebug";
export { hitTestBeamInk, isBeamElementId, selectionGroupMembers } from "./beamHitTest";
export type { ElementBBox, ScoreElementType, SpannerHandleHit, SpannerHandleEnd, DragSnapPoint } from "./hitTest";
export { paintBeatRuler } from "./beatRuler";
export type { RulerTick, RulerConfig } from "./beatRuler";
export {
  initWasm,
  isWasmReady,
  getWasmInitError,
  getWasmMemoryBytes,
  getEngineVersion,
  computeLayout as wasmComputeLayout,
  computeFullScoreLayout as wasmComputeFullScoreLayout,
  computeLayoutBinary as wasmComputeLayoutBinary,
  computeFullScoreLayoutBinary as wasmComputeFullScoreLayoutBinary,
  computeMnxScoreLayout as wasmComputeMnxScoreLayout,
  computeMnxScoreLayoutBinary as wasmComputeMnxScoreLayoutBinary,
  computeSlurPreview as wasmComputeSlurPreview,
  computeNotePreview as wasmComputeNotePreview,
  getScoreInfo,
  wasmExportSvg,
  wasmExportSvgExcerpt,
  createCachedLayoutEngine,
  setEmitLayoutDebug,
  getEmitLayoutDebug,
  EMPTY_LAYOUT_METRICS,
  setWasmTiming,
} from "./wasm";
export { createLayoutService } from "./worker";
export type { LayoutService, AsyncCachedLayoutEngine, LayoutWorkerApi } from "./worker";
export type {
  DisplayList,
  PartSummary,
  RenderCommand,
  ScoreInfo,
  PageLayout,
  BoundingBox,
  MeasureBounds,
  SelectionGroup,
  SlurGeometry,
  SlurPreview,
  SlurPreviewInput,
  NotePreviewInput,
  WasmSvgPage,
  CachedLayoutEngine,
  LayoutDebugInfo,
  PageTurnWarning,
  PageOverflow,
  SystemDebug,
  AboveBreakdown,
  BelowBreakdown,
  MeasureExtreme,
  MeasureSpacing,
  StaffPairDebug,
  GapInfo,
  PlacementDebug,
  LayoutMetrics,
} from "./wasm";
export {
  detectStaves,
  detectHorizonStaves,
  detectStavesForViewMode,
  findStaffAtPosition,
  snapToStaffPosition,
  getStaffPosition,
  paintInputCursor,
  paintGhostNote,
  paintGhostClef,
  extractStickyClefInfo,
  paintStickyClefs,
  stickyClefRailWidth,
  STICKY_CLEF_WIDTH_SPATIA,
  STICKY_CLEF_THRESHOLD_SPATIA,
  paintMeasureNumber,
} from "./overlayPainter";
export type { StaffInfo, GhostNoteOptions, GhostClefOptions, StickyClefInfo } from "./overlayPainter";
export {
  PerfTracker,
  isPerfEnabled,
  enablePerfOverlay,
  disablePerfOverlay,
  isTileCacheDisabled,
  disableTileCache,
  enableTileCache,
  getGlobalPerfTracker,
} from "./perfOverlay";
export type { PatchInfo } from "./perfOverlay";
export { TileCache, DEFAULT_TILE_SIZE, computeDisplayListContentBounds, paintCommandsCulled } from "./tileCache";
export {
  computeHorizonPaperGeometry,
  paintPaperPage,
  HORIZON_PAPER_PADDING,
  PAPER_SHADOW_MARGIN,
} from "./paperPagePainter";
export type { HorizonPaperGeometry } from "./paperPagePainter";
export { beatToX, paintPlayhead, paintPlayheadAtPosition, findSystemYExtent, findPageForY } from "./playheadPainter";
export type { PlayheadPosition, PlayheadDraw } from "./playheadPainter";
export { exportPdf } from "./pdfPainter";
export type { PdfExportOptions } from "./pdfPainter";
export { exportPdfBatch } from "./pdfBatch";
export type { PdfBatchJob, PdfBatchResult, PdfFontAssets } from "./pdfBatch";
export { exportSvg, exportSvgPages } from "./svgPainter";
export type { SvgExportOptions, SvgPage } from "./svgPainter";
export { resolveBasePath, setAssetBasePath } from "./basePath";
export { readAssetBytes } from "./assetBytes";
