import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";
import type {
  DisplayList,
  Engine,
  EngineLoadError,
  LayoutSpacing,
  LayoutError,
  ParseError,
  ScoreMeasurements,
} from "@viritura/score-engine";
import { ScoreView } from "./ScoreView";
import { useScoreView } from "./scoreViewContext";
import type {
  ScoreContentAlign,
  ScoreCoverPagePolicy,
  ScorePageMargins,
  ScoreSpreadFirstPage,
  ScoreViewMode,
} from "@viritura/score-viewer";
import {
  ScoreViewerControls,
  type ScoreFitMode,
  type ScoreViewerControlOptions,
  type ScoreViewerPageSizeOption,
  type ScoreViewerScoreOption,
  type ScoreViewerStaffSizeOption,
  type ScoreViewerControlSurface,
} from "./ScoreViewerControls";
import { useNativeWheelZoom } from "./useNativeWheelZoom";
import { useViewerLayoutControls } from "./viewerLayoutControls";
import { initialReaderFitMode } from "./readerFit";
import { updateViewMode } from "./viewModeChanges";

export interface ScoreViewerProps {
  readonly mnx: string | object;
  readonly assetBaseUrl?: string;
  readonly useWorker?: boolean;
  readonly bare?: boolean;
  readonly pageWidth?: number;
  readonly pageHeight?: number;
  readonly pageMargins?: ScorePageMargins;
  readonly spatium?: number;
  readonly pageSizeOptions?: readonly ScoreViewerPageSizeOption[];
  readonly defaultPageSizeId?: string;
  readonly onPageSizeChange?: (pageSize: ScoreViewerPageSizeOption) => void;
  readonly staffSizeOptions?: readonly ScoreViewerStaffSizeOption[];
  readonly staffSize?: number;
  readonly defaultStaffSize?: number;
  readonly onStaffSizeChange?: (spatium: number) => void;
  readonly scoreIndex?: number;
  readonly defaultScoreIndex?: number;
  readonly onScoreIndexChange?: (scoreIndex: number) => void;
  readonly scoreOptions?: readonly ScoreViewerScoreOption[];
  readonly gap?: number;
  readonly spreadFirstPage?: ScoreSpreadFirstPage;
  readonly coverPage?: ScoreCoverPagePolicy;
  /** Uncontrolled reader cover-page preference. Defaults to `"auto"`. */
  readonly defaultCoverPage?: ScoreCoverPagePolicy;
  readonly onCoverPageChange?: (policy: ScoreCoverPagePolicy) => void;
  readonly spacing?: Pick<LayoutSpacing, "quarterNote" | "systems">;
  readonly viewMode?: ScoreViewMode;
  readonly defaultViewMode?: ScoreViewMode;
  readonly onViewModeChange?: (viewMode: ScoreViewMode) => void;
  readonly availableViewModes?: readonly ScoreViewMode[];
  readonly zoom?: number;
  readonly defaultZoom?: number;
  readonly onZoomChange?: (zoom: number) => void;
  readonly minZoom?: number;
  readonly maxZoom?: number;
  readonly zoomStep?: number;
  readonly fitMode?: ScoreFitMode;
  /** Defaults to page fit for reader pages/spreads and width fit for vertical scroll. */
  readonly defaultFitMode?: ScoreFitMode;
  readonly onFitModeChange?: (fitMode: ScoreFitMode) => void;
  readonly controls?: boolean | ScoreViewerControlOptions;
  readonly controlSurface?: ScoreViewerControlSurface;
  readonly enableCtrlWheelZoom?: boolean;
  readonly className?: string;
  readonly style?: CSSProperties;
  readonly viewportClassName?: string;
  readonly viewportStyle?: CSSProperties;
  readonly scoreClassName?: string;
  readonly scoreStyle?: CSSProperties;
  readonly pageClassName?: string;
  readonly pageStyle?: CSSProperties;
  readonly pageBackground?: string;
  /** `"center"` centers small content; `"page"` centers and separates page/spread frames. Default `"start"`. */
  readonly contentAlign?: ScoreContentAlign;
  readonly loadingFallback?: ReactNode;
  readonly errorFallback?: (err: Error) => ReactNode;
  readonly onReady?: (info: { engine: Engine; displayList: DisplayList }) => void;
  readonly onPaint?: (info: { engine: Engine; displayList: DisplayList }) => void;
  readonly onError?: (err: EngineLoadError | ParseError | LayoutError) => void;
  readonly children?: ReactNode;
}

interface ViewportSize {
  readonly width: number;
  readonly height: number;
}

function ViewportObserver({ onResize }: { readonly onResize: (size: ViewportSize) => void }) {
  const { viewer } = useScoreView();
  useEffect(() => {
    if (!viewer) return;
    const report = () => onResize({ width: viewer.viewport.clientWidth, height: viewer.viewport.clientHeight });
    const observer = new ResizeObserver(report);
    observer.observe(viewer.viewport);
    report();
    return () => observer.disconnect();
  }, [viewer, onResize]);
  return null;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function getPrimaryPageHeight(measurements: ScoreMeasurements | null, pageHeight: number): number {
  return measurements?.pages[0]?.height ?? pageHeight;
}

function getViewportPadding(): number {
  return 48;
}

function computeFitZoom(args: {
  readonly fitMode: ScoreFitMode;
  readonly viewportSize: ViewportSize;
  readonly measurements: ScoreMeasurements | null;
  readonly horizonHeight: number | null;
  readonly bare?: boolean;
  readonly pageWidth: number;
  readonly pageHeight: number;
  readonly viewMode: ScoreViewMode;
  readonly gap: number;
  readonly minZoom: number;
  readonly maxZoom: number;
}): number | null {
  const { fitMode, viewportSize, measurements, pageWidth, pageHeight, viewMode, gap, minZoom, maxZoom } = args;
  if (fitMode === "none" || viewportSize.width <= 0 || viewportSize.height <= 0) return null;
  const padding = args.bare ? 0 : getViewportPadding();
  const usableWidth = Math.max(1, viewportSize.width - padding);
  const usableHeight = Math.max(1, viewportSize.height - padding);
  const layoutWidth = measurements?.pages[0]?.width ?? Math.max(1, pageWidth);
  const spread = viewMode === "spread" || viewMode === "spread-horizontal" || viewMode === "reader-spread";
  const contentWidth = layoutWidth * (spread ? 2 : 1);
  const primaryPageHeight = getPrimaryPageHeight(measurements, pageHeight);
  if (fitMode === "height") {
    const height = viewMode === "horizon" ? args.horizonHeight : primaryPageHeight;
    return height == null ? null : clamp(usableHeight / Math.max(1, height), minZoom, maxZoom);
  }
  const widthZoom = Math.max(1, usableWidth - (spread ? gap : 0)) / contentWidth;
  const pageZoom = Math.min(widthZoom, usableHeight / primaryPageHeight);
  return clamp(fitMode === "page" ? pageZoom : widthZoom, minZoom, maxZoom);
}

function updateUncontrolled<T>(controlledValue: T | undefined, nextValue: T, setter: (value: T) => void): void {
  if (controlledValue == null) setter(nextValue);
}

function getInitialViewMode(
  controlledViewMode: ScoreViewMode | undefined,
  defaultViewMode: ScoreViewMode,
): ScoreViewMode {
  return controlledViewMode ?? defaultViewMode;
}

// eslint-disable-next-line max-lines-per-function -- public component shell: declares props, score-index controlled/uncontrolled state, WASM init effect, scroll-into-view effect, score-selector dropdown, and JSX render. Sub-pieces are external (ScoreViewerInner, useEmbeddedAssets); the remaining shell is single-concept (controlled-vs-uncontrolled + render).
export function ScoreViewer({
  mnx,
  assetBaseUrl,
  useWorker,
  bare,
  pageWidth = 800,
  pageHeight = pageWidth * (297 / 210),
  pageMargins,
  spatium = 7,
  pageSizeOptions: providedPageSizeOptions,
  defaultPageSizeId,
  onPageSizeChange,
  staffSizeOptions: providedStaffSizeOptions,
  staffSize: controlledStaffSize,
  defaultStaffSize,
  onStaffSizeChange,
  scoreIndex: controlledScoreIndex,
  defaultScoreIndex = 0,
  onScoreIndexChange,
  scoreOptions = [],
  gap = 16,
  spreadFirstPage = "single",
  coverPage: controlledCoverPage,
  defaultCoverPage,
  onCoverPageChange,
  spacing,
  viewMode: controlledViewMode,
  defaultViewMode = "page",
  onViewModeChange,
  availableViewModes: providedViewModes,
  zoom: controlledZoom,
  defaultZoom = 1,
  onZoomChange,
  minZoom = 0.25,
  maxZoom = 2,
  zoomStep = 0.05,
  fitMode: controlledFitMode,
  defaultFitMode,
  onFitModeChange,
  controls = true,
  controlSurface = "floating-status",
  enableCtrlWheelZoom = true,
  className,
  style,
  viewportClassName,
  viewportStyle,
  scoreClassName,
  scoreStyle,
  pageClassName,
  pageStyle,
  pageBackground,
  contentAlign,
  loadingFallback,
  errorFallback,
  onReady,
  onPaint,
  onError,
  children,
}: ScoreViewerProps) {
  const viewerRef = useRef<HTMLDivElement | null>(null);
  const [uncontrolledScoreIndex, setUncontrolledScoreIndex] = useState(defaultScoreIndex);
  const [uncontrolledViewMode, setUncontrolledViewMode] = useState(defaultViewMode);
  const [uncontrolledZoom, setUncontrolledZoom] = useState(defaultZoom);
  const [uncontrolledFitMode, setUncontrolledFitMode] = useState(
    initialReaderFitMode(getInitialViewMode(controlledViewMode, defaultViewMode), defaultFitMode),
  );
  const [uncontrolledCoverPage, setUncontrolledCoverPage] = useState(defaultCoverPage ?? "auto");
  const [viewportSize, setViewportSize] = useState<ViewportSize>({ width: 0, height: 0 });
  const [measurements, setMeasurements] = useState<ScoreMeasurements | null>(null);
  const [horizonHeight, setHorizonHeight] = useState<number | null>(null);

  const scoreIndex = controlledScoreIndex ?? uncontrolledScoreIndex;
  const viewMode = controlledViewMode ?? uncontrolledViewMode;
  const zoom = controlledZoom ?? uncontrolledZoom;
  const coverPage = controlledCoverPage ?? uncontrolledCoverPage;
  const fitMode = controlledFitMode ?? uncontrolledFitMode;
  const {
    pageSizeId,
    staffSize,
    effectivePageWidth,
    effectivePageHeight,
    pageSizeOptions,
    staffSizeOptions,
    setPageSize,
    setSpatium,
  } = useViewerLayoutControls({
    pageWidth,
    pageHeight,
    spatium,
    pageSizeOptions: providedPageSizeOptions,
    staffSizeOptions: providedStaffSizeOptions,
    defaultPageSizeId,
    controlledStaffSize,
    defaultStaffSize,
    onPageSizeChange,
    onStaffSizeChange,
  });

  const setScoreIndex = useCallback(
    (nextScoreIndex: number) => {
      updateUncontrolled(controlledScoreIndex, nextScoreIndex, setUncontrolledScoreIndex);
      onScoreIndexChange?.(nextScoreIndex);
    },
    [controlledScoreIndex, onScoreIndexChange],
  );

  const setViewMode = useCallback(
    (nextViewMode: ScoreViewMode) => {
      updateViewMode({
        nextViewMode,
        currentViewMode: viewMode,
        fitMode,
        controlledViewMode,
        controlledFitMode,
        setUncontrolledViewMode,
        setUncontrolledFitMode,
        onViewModeChange,
        onFitModeChange,
      });
    },
    [controlledFitMode, controlledViewMode, fitMode, onFitModeChange, onViewModeChange, viewMode],
  );

  const setCoverPage = useCallback(
    (nextCoverPage: ScoreCoverPagePolicy) => {
      if (controlledCoverPage == null) setUncontrolledCoverPage(nextCoverPage);
      onCoverPageChange?.(nextCoverPage);
    },
    [controlledCoverPage, onCoverPageChange],
  );

  const setFitMode = useCallback(
    (nextFitMode: ScoreFitMode) => {
      updateUncontrolled(controlledFitMode, nextFitMode, setUncontrolledFitMode);
      onFitModeChange?.(nextFitMode);
    },
    [controlledFitMode, onFitModeChange],
  );

  const setZoom = useCallback(
    (nextZoom: number, options: { readonly preserveFit?: boolean } = {}) => {
      const clampedZoom = clamp(nextZoom, minZoom, maxZoom);
      if (!options.preserveFit) {
        if (controlledFitMode == null) setUncontrolledFitMode("none");
        onFitModeChange?.("none");
      }
      if (controlledZoom == null) setUncontrolledZoom(clampedZoom);
      onZoomChange?.(clampedZoom);
    },
    [controlledFitMode, controlledZoom, maxZoom, minZoom, onFitModeChange, onZoomChange],
  );

  useEffect(() => {
    if (scoreOptions.length === 0) return;
    if (scoreOptions.some((option) => option.index === scoreIndex)) return;
    setScoreIndex(scoreOptions[0]?.index ?? 0);
  }, [scoreIndex, scoreOptions, setScoreIndex]);

  const fitZoom = useMemo(
    () =>
      computeFitZoom({
        fitMode,
        viewportSize,
        measurements,
        horizonHeight,
        bare,
        pageWidth: effectivePageWidth,
        pageHeight: effectivePageHeight,
        viewMode,
        gap,
        minZoom,
        maxZoom,
      }),
    [
      measurements,
      horizonHeight,
      bare,
      effectivePageHeight,
      effectivePageWidth,
      fitMode,
      gap,
      maxZoom,
      minZoom,
      viewMode,
      viewportSize,
    ],
  );

  useEffect(() => {
    if (fitZoom == null) return;
    if (Math.abs(fitZoom - zoom) < 0.001) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- controlled-sync effect — external source seeds local state when it changes
    if (controlledZoom == null) setUncontrolledZoom(fitZoom);
    onZoomChange?.(fitZoom);
  }, [controlledZoom, fitZoom, onZoomChange, zoom]);

  const handleReady = useCallback(
    (info: { engine: Engine; displayList: DisplayList }) => {
      setMeasurements(info.engine.measure(info.displayList));
      const paper = viewMode === "horizon" ? info.engine.horizonPaper(info.displayList) : null;
      setHorizonHeight(paper ? Math.max(paper.height, paper.contentHeight) : null);
      onReady?.(info);
    },
    [onReady, viewMode],
  );

  useNativeWheelZoom({ viewerRef, enabled: enableCtrlWheelZoom, zoom, zoomStep, setZoom });

  const viewerStyle: CSSProperties = {
    position: "relative",
    width: "100%",
    height: "100%",
    minWidth: 0,
    minHeight: 0,
    overflow: "hidden",
    background: "#eceef1",
    color: "#1d232f",
    ...style,
  };

  const viewportBaseStyle: CSSProperties = {
    position: "absolute",
    inset: 0,
    overflow: "hidden",
    boxSizing: "border-box",
    ...viewportStyle,
  };

  const scoreBaseStyle: CSSProperties = {
    margin: viewMode === "horizontal" || viewMode === "spread-horizontal" || viewMode === "horizon" ? "0" : "0 auto",
    ...scoreStyle,
  };

  return (
    <div ref={viewerRef} className={className} style={viewerStyle}>
      <div className={viewportClassName} style={viewportBaseStyle}>
        <ScoreView
          mnx={mnx}
          assetBaseUrl={assetBaseUrl}
          useWorker={useWorker}
          bare={bare}
          pageWidth={effectivePageWidth}
          pageHeight={effectivePageHeight}
          pageMargins={pageMargins}
          spatium={staffSize}
          scoreIndex={scoreIndex}
          viewMode={viewMode}
          zoom={zoom}
          gap={gap}
          spreadFirstPage={spreadFirstPage}
          coverPage={coverPage}
          spacing={spacing}
          pageClassName={pageClassName}
          pageStyle={pageStyle}
          pageBackground={pageBackground}
          contentAlign={contentAlign}
          className={scoreClassName}
          style={scoreBaseStyle}
          loadingFallback={loadingFallback}
          errorFallback={errorFallback}
          onReady={handleReady}
          onPaint={onPaint}
          onError={onError}
        >
          <ViewportObserver onResize={setViewportSize} />
          {children}
        </ScoreView>
      </div>

      <ScoreViewerControls
        scoreIndex={scoreIndex}
        onScoreIndexChange={setScoreIndex}
        scoreOptions={scoreOptions}
        pageSizeId={pageSizeId}
        onPageSizeChange={setPageSize}
        pageSizeOptions={pageSizeOptions}
        staffSize={staffSize}
        onStaffSizeChange={setSpatium}
        staffSizeOptions={staffSizeOptions}
        showLayoutSettings={viewMode !== "horizon"}
        coverPage={coverPage}
        onCoverPageChange={setCoverPage}
        viewMode={viewMode}
        onViewModeChange={setViewMode}
        availableViewModes={providedViewModes}
        zoom={zoom}
        onZoomChange={setZoom}
        fitMode={fitMode}
        onFitModeChange={setFitMode}
        controls={controls}
        surface={controlSurface}
        minZoom={minZoom}
        maxZoom={maxZoom}
        zoomStep={zoomStep}
      />
    </div>
  );
}
