import {
  loadEngine,
  type DisplayList,
  type Engine,
  type LayoutWorker,
  type ScoreMeasurements,
} from "@viritura/score-engine";
import { layoutOptionsFor, type ResponsiveViewportSize } from "./layoutRequest";
import { arrangePages, contentOffset, pageFrame, pageFrameGap } from "./pageArrangement";
import { followOffset } from "./playheadFollow";
import { needsArrangement, needsLayout } from "./presentationChanges";
import { readerCoverPageOffset } from "./readerSpread";
import { readerHorizontalOffset, readerHorizontalOverflow } from "./readerScroll";
import type { ScoreArrangement, ScoreViewerHandle, ScoreViewerOptions } from "./types";
import { fitZoom } from "./zoom";

const emptyArrangement: ScoreArrangement = { positions: [], width: 0, height: 0 };
/** Viewport padding around the score surface, in CSS pixels. */
const VIEWPORT_PADDING = 24;
const RESPONSIVE_LAYOUT_SETTLE_MS = 150;

function pixel(value: number): string {
  return `${value}px`;
}

/**
 * Mount an independent score viewport. All owned DOM, observers, frames and
 * workers are released by `destroy()`. The host owns the element and its size.
 */
// eslint-disable-next-line max-lines-per-function, max-statements -- the mount owns one cohesive DOM/observer/layout lifecycle and its closures must share cancellation state
export function mountScore(
  element: HTMLElement,
  initialMnx: string | object | null,
  initialOptions: ScoreViewerOptions = {},
): ScoreViewerHandle {
  let options = { ...initialOptions };
  let mnx = initialMnx;
  let engine: Engine | null = options.engine ?? null;
  let displayList: DisplayList | null = null;
  let measurements: ScoreMeasurements | null = null;
  let arrangement = emptyArrangement;
  let zoom = typeof options.zoom === "number" ? options.zoom : 1;
  let worker: LayoutWorker | null = null;
  let destroyed = false;
  let generation = 0;
  let frame = 0;
  let pixelRatio = 0;
  let surfaceOffsetX = 0;
  let surfaceOffsetY = 0;
  let coverPageOffset = false;
  let lastResponsiveSize: ResponsiveViewportSize | undefined;
  let resizeTimer: ReturnType<typeof setTimeout> | undefined;
  let paintedPages = new Set<number>();
  const viewport = document.createElement("div");
  const surface = document.createElement("div");
  const pages = document.createElement("div");
  const paperSheet = document.createElement("div");
  const cursor = document.createElement("div");
  const status = document.createElement("div");
  const horizonCanvas = document.createElement("canvas");
  const pageElements = new Map<number, HTMLCanvasElement>();
  viewport.style.cssText = "position:relative;width:100%;height:100%;box-sizing:border-box;overflow:auto;";
  viewport.style.overflowX = readerHorizontalOverflow(options.viewMode);
  viewport.style.padding = pixel(VIEWPORT_PADDING);
  viewport.style.background = options.background ?? "";
  surface.style.cssText = "position:relative;";
  pages.style.cssText = "position:absolute;inset:0;pointer-events:none;";
  paperSheet.style.cssText = "position:absolute;pointer-events:none;";
  cursor.style.cssText = "position:absolute;width:2px;background:var(--brand, #215e4e);pointer-events:none;z-index:5;";
  status.style.cssText = "padding:16px;color:#666;";
  horizonCanvas.style.cssText = "position:absolute;pointer-events:none;";
  surface.append(paperSheet, pages, horizonCanvas, cursor);
  viewport.append(surface);
  element.replaceChildren(viewport, status);
  let tileRenderer: ReturnType<Engine["createTileRenderer"]> | null = null;

  function error(reason: unknown): void {
    if (destroyed) return;
    const exception = reason instanceof Error ? reason : new Error(String(reason));
    status.textContent = `Score error: ${exception.message}`;
    status.style.color = "#b00";
    status.hidden = false;
    viewport.hidden = true;
    options.onError?.(exception);
  }

  // Consumers may override the inline padding (for example a bare embed).
  function viewportPadding(): number {
    return Number.parseFloat(viewport.style.paddingLeft) || 0;
  }

  function responsiveSize(): ResponsiveViewportSize {
    return {
      width: Math.max(1, element.clientWidth - 2 * viewportPadding()),
      height: Math.max(1, element.clientHeight - 2 * viewportPadding()),
    };
  }

  function isResponsiveMode(): boolean {
    return (
      options.viewMode === "reader-page" || options.viewMode === "reader-spread" || options.viewMode === "reader-scroll"
    );
  }

  function arrangedSpreadFirstPage(): "single" | "paired" | undefined {
    return options.viewMode === "reader-spread" ? "paired" : options.spreadFirstPage;
  }

  function resolveZoom(
    measured: ScoreMeasurements,
    list: DisplayList,
    viewMode: NonNullable<ScoreViewerOptions["viewMode"]>,
    gap: number,
  ): number {
    const requested = options.zoom ?? 1;
    if (typeof requested === "number") return requested;
    return fitZoom(
      requested,
      { width: viewport.clientWidth, height: viewport.clientHeight },
      measured.pages[0] ?? { width: list.width, height: list.height },
      viewMode,
      gap,
    );
  }

  function resolveCoverPageOffset(loadedEngine: Engine, list: DisplayList): boolean {
    if (options.viewMode !== "reader-spread") return false;
    return readerCoverPageOffset(options.coverPage, loadedEngine.systems(list));
  }

  function resolveFrameGap(
    measured: ScoreMeasurements,
    currentZoom: number,
    viewMode: NonNullable<ScoreViewerOptions["viewMode"]>,
    gap: number,
  ): number | undefined {
    if (options.contentAlign !== "page" || viewMode === "horizon") return undefined;
    return pageFrameGap(measured.pages, currentZoom, gap, viewMode, {
      width: viewport.clientWidth - 2 * viewportPadding(),
      height: viewport.clientHeight - 2 * viewportPadding(),
    });
  }

  function schedule(): void {
    if (!frame && !destroyed) frame = requestAnimationFrame(paintFrame);
  }

  /** Size the surface and offset it for `contentAlign`. `horizonHeight` is null outside horizon mode. */
  function placeSurface(horizonHeight: number | null): void {
    const centered = options.contentAlign === "center";
    const framed = options.contentAlign === "page" && horizonHeight == null;
    const inner = {
      width: Math.max(0, viewport.clientWidth - 2 * viewportPadding()),
      height: Math.max(0, viewport.clientHeight - 2 * viewportPadding()),
    };
    let contentWidth = arrangement.width;
    let contentHeight = horizonHeight ?? arrangement.height;
    const spread =
      options.viewMode === "spread" || options.viewMode === "spread-horizontal" || options.viewMode === "reader-spread";
    const frameWidth =
      Math.max(0, ...arrangement.positions.map((page) => page.width)) * (spread ? 2 : 1) +
      (spread ? (options.pageGap ?? 16) : 0);
    const frameHeight = Math.max(0, ...arrangement.positions.map((page) => page.height));
    if (framed) {
      const last = pageFrame(
        arrangement.positions,
        arrangement.positions.length - 1,
        options.viewMode ?? "page",
        arrangedSpreadFirstPage(),
        coverPageOffset,
      );
      if (last) {
        contentWidth = Math.max(contentWidth, last.x + last.width / 2 + frameWidth / 2);
        contentHeight = Math.max(contentHeight, last.y + last.height / 2 + frameHeight / 2);
      }
    }
    const offset = contentOffset(
      framed ? "center" : options.contentAlign,
      inner,
      framed ? { width: frameWidth, height: frameHeight } : { width: contentWidth, height: contentHeight },
    );
    surfaceOffsetX = offset.x;
    surfaceOffsetY = offset.y;
    surface.style.width = pixel(contentWidth);
    surface.style.height = pixel(
      horizonHeight != null && !centered ? Math.max(contentHeight, inner.height) : contentHeight,
    );
    surface.style.background =
      options.viewMode === "reader-scroll"
        ? options.pageBackground === "transparent"
          ? "transparent"
          : (options.pageBackground ?? "#fff")
        : "";
    const flush =
      horizonHeight != null || options.viewMode === "horizontal" || options.viewMode === "spread-horizontal";
    surface.style.margin = framed
      ? `${pixel(offset.y)} ${pixel(offset.x)}`
      : centered
        ? `${pixel(offset.y)} 0 0 ${pixel(offset.x)}`
        : flush
          ? "0"
          : "0 auto";
  }

  function arrange(): void {
    if (!engine || !displayList || !measurements) return;
    const viewMode = options.viewMode ?? "page";
    const pageGap = options.pageGap ?? 16;
    zoom = resolveZoom(measurements, displayList, viewMode, pageGap);
    zoom = Math.max(0.01, zoom);
    coverPageOffset = resolveCoverPageOffset(engine, displayList);
    arrangement = arrangePages({
      pages: measurements.pages,
      zoom,
      gap: pageGap,
      viewMode,
      pagesPerRow: options.pagesPerRow,
      spreadFirstPage: arrangedSpreadFirstPage(),
      frameGap: resolveFrameGap(measurements, zoom, viewMode, pageGap),
      coverPageOffset,
    });
    const horizon = options.viewMode === "horizon";
    const continuous = options.viewMode === "reader-scroll";
    const paper = horizon ? engine.horizonPaper(displayList) : null;
    placeSurface(horizon ? (paper?.contentHeight ?? 0) * zoom : null);
    paperSheet.hidden = !paper;
    if (paper) {
      paperSheet.style.left = pixel(paper.x * zoom);
      paperSheet.style.top = pixel(paper.y * zoom);
      paperSheet.style.width = pixel(paper.width * zoom);
      paperSheet.style.height = pixel(paper.height * zoom);
      paperSheet.style.background = options.pageBackground ?? "#fff";
      paperSheet.style.boxShadow = options.pageBackground === "transparent" ? "none" : "0 2px 14px rgba(0,0,0,.24)";
    }
    horizonCanvas.hidden = !(horizon || continuous);
    cursor.hidden = !options.playhead;
    if (horizon || continuous) {
      pages.replaceChildren();
      pageElements.clear();
      tileRenderer ??= engine.createTileRenderer();
      tileRenderer.invalidate();
    } else {
      horizonCanvas.width = 0;
      horizonCanvas.height = 0;
      pages.replaceChildren();
      pageElements.clear();
    }
    paintedPages = new Set();
    options.onLayout?.(measurements, arrangement);
    positionCursor();
    schedule();
  }

  function positionCursor(): void {
    if (!engine || !displayList || !options.playhead) {
      cursor.hidden = true;
      return;
    }
    const geometry = engine.playhead(displayList, options.playhead);
    const page = geometry && arrangement.positions[geometry.page];
    if (!geometry || !page) {
      cursor.hidden = true;
      return;
    }
    cursor.hidden = false;
    const x = page.x + geometry.x * zoom;
    const y = page.y + geometry.y * zoom;
    cursor.style.left = pixel(x);
    cursor.style.top = pixel(y);
    cursor.style.height = pixel(geometry.height * zoom);
    if (options.playhead.follow) {
      viewport.scrollLeft = readerHorizontalOffset(
        options.viewMode,
        followOffset(x, 2, viewport.scrollLeft, viewport.clientWidth, 1 / 3),
      );
      viewport.scrollTop = followOffset(y, geometry.height * zoom, viewport.scrollTop, viewport.clientHeight, 1 / 2);
    }
  }

  // eslint-disable-next-line complexity, max-statements -- visible-page virtualization and horizon tile paint share a single scheduled frame
  function paintFrame(): void {
    frame = 0;
    if (!engine || !displayList || !measurements || destroyed) return;
    const dpr = window.devicePixelRatio || 1;
    if (pixelRatio !== dpr) {
      pixelRatio = dpr;
      paintedPages.clear();
      tileRenderer?.invalidate();
    }
    if (options.viewMode === "horizon" || options.viewMode === "reader-scroll") {
      const width = viewport.clientWidth;
      const height = viewport.clientHeight;
      const canvasWidth = Math.ceil(width * dpr);
      const canvasHeight = Math.ceil(height * dpr);
      if (horizonCanvas.width !== canvasWidth) horizonCanvas.width = canvasWidth;
      if (horizonCanvas.height !== canvasHeight) horizonCanvas.height = canvasHeight;
      horizonCanvas.style.width = pixel(width);
      horizonCanvas.style.height = pixel(height);
      // Cover exactly the visible viewport, expressed in surface coordinates,
      // so the canvas never extends the scrollable area.
      const left = viewport.scrollLeft - viewportPadding() - surfaceOffsetX;
      const top = viewport.scrollTop - viewportPadding() - surfaceOffsetY;
      horizonCanvas.style.left = pixel(left);
      horizonCanvas.style.top = pixel(top);
      const pending = tileRenderer?.paint(horizonCanvas, displayList, {
        scrollX: left / zoom,
        scrollY: top / zoom,
        zoom,
        ink: options.ink,
      });
      if (pending) schedule();
      else options.onPaint?.();
      return;
    }
    const minX = viewport.scrollLeft - surfaceOffsetX - viewportPadding() - 100;
    const maxX = minX + viewport.clientWidth + 200;
    const minY = viewport.scrollTop - surfaceOffsetY - viewportPadding() - 100;
    const maxY = minY + viewport.clientHeight + 200;
    for (const page of arrangement.positions) {
      const visible = page.x + page.width >= minX && page.x <= maxX && page.y + page.height >= minY && page.y <= maxY;
      let canvas = pageElements.get(page.page);
      if (!visible) {
        canvas?.remove();
        pageElements.delete(page.page);
        paintedPages.delete(page.page);
        continue;
      }
      if (!canvas) {
        canvas = document.createElement("canvas");
        canvas.dataset.page = String(page.page);
        canvas.style.position = "absolute";
        canvas.style.boxShadow = options.pageBackground === "transparent" ? "none" : "0 2px 14px rgba(0,0,0,.24)";
        pages.append(canvas);
        pageElements.set(page.page, canvas);
      }
      canvas.style.left = pixel(page.x);
      canvas.style.top = pixel(page.y);
      canvas.style.width = pixel(page.width);
      canvas.style.height = pixel(page.height);
      const width = Math.ceil(page.width * dpr);
      const height = Math.ceil(page.height * dpr);
      if (canvas.width !== width) canvas.width = width;
      if (canvas.height !== height) canvas.height = height;
      if (paintedPages.has(page.page)) continue;
      const ctx = canvas.getContext("2d");
      if (!ctx) continue;
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, width, height);
      ctx.setTransform(dpr * zoom, 0, 0, dpr * zoom, 0, 0);
      if (options.pageBackground !== "transparent") {
        ctx.fillStyle = options.pageBackground ?? "#fff";
        ctx.fillRect(0, 0, page.width / zoom, page.height / zoom);
      }
      engine.paint(ctx, displayList, { page: page.page, ink: options.ink });
      paintedPages.add(page.page);
    }
    options.onPaint?.();
  }

  async function layout(): Promise<void> {
    const current = ++generation;
    if (mnx == null) {
      displayList = null;
      measurements = null;
      arrangement = emptyArrangement;
      pages.replaceChildren();
      pageElements.clear();
      paintedPages.clear();
      cursor.hidden = true;
      horizonCanvas.width = 0;
      horizonCanvas.height = 0;
      surface.style.width = "0";
      surface.style.height = "0";
      status.hidden = true;
      viewport.hidden = true;
      return;
    }
    const keepResponsiveFrame = Boolean(displayList && isResponsiveMode());
    if (!keepResponsiveFrame) {
      status.textContent = "Loading score";
      status.style.color = "#666";
      status.hidden = false;
      viewport.hidden = true;
      options.onLoading?.();
    }
    const size = isResponsiveMode() ? responsiveSize() : undefined;
    lastResponsiveSize = size;
    try {
      const loaded = engine ?? (await loadEngine({ assetBaseUrl: options.assetBaseUrl, textFont: options.textFont }));
      if (destroyed || current !== generation) return;
      engine = loaded;
      if (options.useWorker && !worker) worker = loaded.createLayoutWorker();
      if (!options.useWorker && worker) {
        worker.dispose();
        worker = null;
      }
      const requestOptions = layoutOptionsFor(options, size);
      const list = worker ? await worker.layout(mnx, requestOptions) : loaded.layout(mnx, requestOptions);
      if (destroyed || current !== generation) return;
      displayList = list;
      measurements = loaded.measure(list);
      status.hidden = true;
      viewport.hidden = false;
      arrange();
      options.onReady?.({ engine: loaded, displayList: list });
    } catch (reason) {
      if (current === generation) error(reason);
    }
  }

  function onViewportResize(): void {
    if (!displayList) return;
    if (!isResponsiveMode()) {
      arrange();
      return;
    }
    const next = responsiveSize();
    if (lastResponsiveSize && next.width === lastResponsiveSize.width && next.height === lastResponsiveSize.height) {
      return;
    }
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => {
      const settled = responsiveSize();
      if (
        lastResponsiveSize &&
        settled.width === lastResponsiveSize.width &&
        settled.height === lastResponsiveSize.height
      ) {
        return;
      }
      void layout();
    }, RESPONSIVE_LAYOUT_SETTLE_MS);
  }

  const resizeObserver = typeof ResizeObserver !== "undefined" ? new ResizeObserver(onViewportResize) : null;
  lastResponsiveSize = isResponsiveMode() ? responsiveSize() : undefined;
  resizeObserver?.observe(element);
  resizeObserver?.observe(viewport);
  const onScroll = () => {
    if (options.viewMode === "reader-scroll" && viewport.scrollLeft !== 0) viewport.scrollLeft = 0;
    schedule();
  };
  viewport.addEventListener("scroll", onScroll, { passive: true });
  const onWindowResize = () => {
    schedule();
    onViewportResize();
  };
  window.addEventListener("resize", onWindowResize);
  let ratioQuery: MediaQueryList | null = null;
  const onRatioChange = () => {
    ratioQuery?.removeEventListener("change", onRatioChange);
    ratioQuery = window.matchMedia(`(resolution: ${window.devicePixelRatio || 1}dppx)`);
    ratioQuery.addEventListener("change", onRatioChange);
    schedule();
  };
  if (typeof window.matchMedia === "function") onRatioChange();
  void layout();

  return {
    get engine() {
      return engine;
    },
    get displayList() {
      return displayList;
    },
    get measurements() {
      return measurements;
    },
    get arrangement() {
      return arrangement;
    },
    get zoom() {
      return zoom;
    },
    viewport,
    surface,
    update(next) {
      mnx = next;
      void layout();
    },
    setOptions(next) {
      const previous = options;
      options = { ...options, ...next };
      if (next.engine && next.engine !== engine) {
        worker?.dispose();
        worker = null;
        engine = next.engine;
      }
      viewport.style.overflowX = readerHorizontalOverflow(options.viewMode);
      if (options.viewMode === "reader-scroll") viewport.scrollLeft = 0;
      if (needsLayout(previous, options)) {
        void layout();
        return;
      }
      if (displayList && measurements) {
        if (needsArrangement(previous, options)) arrange();
        positionCursor();
      }
      viewport.style.background = options.background ?? "";
    },
    zoomTo(next) {
      options = { ...options, zoom: next };
      arrange();
    },
    scrollToPosition(position) {
      if (!engine || !displayList) return;
      const point = engine.positionToCanvas(displayList, position);
      const page = point && arrangement.positions[point.page];
      if (!point || !page) return;
      viewport.scrollLeft = readerHorizontalOffset(
        options.viewMode,
        page.x + point.x * zoom - viewport.clientWidth / 3,
      );
      viewport.scrollTop = Math.max(0, page.y + point.y * zoom - viewport.clientHeight / 2);
    },
    scrollToPage(page) {
      const frame = pageFrame(
        arrangement.positions,
        page,
        options.viewMode ?? "page",
        arrangedSpreadFirstPage(),
        coverPageOffset,
      );
      if (!frame) throw new RangeError(`Missing score page ${page}`);
      viewport.scrollTo({
        left: readerHorizontalOffset(
          options.viewMode,
          viewportPadding() + surfaceOffsetX + frame.x + frame.width / 2 - viewport.clientWidth / 2,
        ),
        top: Math.max(0, viewportPadding() + surfaceOffsetY + frame.y + frame.height / 2 - viewport.clientHeight / 2),
        behavior: "instant",
      });
    },
    playheadGeometry() {
      return engine && displayList && options.playhead ? engine.playhead(displayList, options.playhead) : null;
    },
    destroy() {
      if (destroyed) return;
      destroyed = true;
      generation++;
      cancelAnimationFrame(frame);
      clearTimeout(resizeTimer);
      worker?.dispose();
      resizeObserver?.disconnect();
      viewport.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onWindowResize);
      ratioQuery?.removeEventListener("change", onRatioChange);
      viewport.remove();
      status.remove();
    },
  };
}
