import { useEffect, useMemo, useState, type RefObject } from "react";
import { resolveScorePageSetup, type PageSetup, type Score } from "@viritura/core";
import type { WriteViewMode as ViewMode } from "@viritura/ui";
import {
  applyReaderView,
  readerPageMarginMm,
  type LayoutPageSetup,
  type ReaderPageArea,
  type ReaderViewSettings,
} from "../../readerView";
import { PX_PER_MM } from "./constants";

/** Zoom changes smaller than this fraction keep the current page size. */
const ZOOM_TOLERANCE = 0.01;
const SETTLE_MS = 150;

type SafeArea = { left?: number; top?: number; right?: number; bottom?: number } | undefined;

interface ReaderPageSetupArgs {
  readerView: ReaderViewSettings | undefined;
  pageSetupOverride: PageSetup | undefined;
  score: Score | null;
  scoreIndex: number;
  viewMode: ViewMode;
  containerRef: RefObject<HTMLElement | null>;
  zoom: number;
  safeArea: SafeArea;
  displayList: import("@viritura/renderer").DisplayList | null;
  documentGeneration: number;
}

/**
 * Track the visible canvas area in mm at the settled zoom. Pages sized from
 * this area fill the window, and a fit-to-view zoom reproduces the same area,
 * so fitting and reflowing reach a fixed point instead of chasing each other.
 */
function useReaderPageArea(
  containerRef: RefObject<HTMLElement | null>,
  zoom: number,
  safeArea: SafeArea,
  enabled: boolean,
): ReaderPageArea | null {
  const [size, setSize] = useState<{ width: number; height: number } | null>(null);
  const [layoutZoom, setLayoutZoom] = useState(zoom);

  useEffect(() => {
    const el = containerRef.current;
    if (!enabled || !el) return;
    let first = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const measure = () => setSize({ width: el.clientWidth, height: el.clientHeight });
    const observer = new ResizeObserver(() => {
      clearTimeout(timer);
      if (first) {
        first = false;
        measure();
      } else {
        timer = setTimeout(measure, SETTLE_MS);
      }
    });
    observer.observe(el);
    return () => {
      observer.disconnect();
      clearTimeout(timer);
    };
  }, [containerRef, enabled]);

  useEffect(() => {
    if (!enabled || zoom <= 0 || Math.abs(zoom - layoutZoom) <= layoutZoom * ZOOM_TOLERANCE) return;
    const timer = setTimeout(() => setLayoutZoom(zoom), SETTLE_MS);
    return () => clearTimeout(timer);
  }, [enabled, zoom, layoutZoom]);

  if (!enabled || !size || layoutZoom <= 0) return null;
  const { left = 0, top = 0, right = 0, bottom = 0 } = safeArea ?? {};
  const widthPx = Math.max(1, size.width - left - right);
  const heightPx = Math.max(1, size.height - top - bottom);
  return { widthMm: widthPx / layoutZoom / PX_PER_MM, heightMm: heightPx / layoutZoom / PX_PER_MM };
}

/**
 * Resolve the page setup the canvas lays out with: the caller's override (or
 * the score's own setup) with any reader view overrides applied. Returns the
 * caller's override unchanged when no reader override is active, and keeps a
 * stable identity while the resolved values are unchanged so layout effects
 * only rerun on real changes.
 */
export function useReaderPageSetup(args: ReaderPageSetupArgs): LayoutPageSetup | undefined {
  const {
    readerView,
    pageSetupOverride,
    score,
    scoreIndex,
    viewMode,
    containerRef,
    zoom,
    safeArea,
    displayList,
    documentGeneration,
  } = args;
  const fit = readerView?.responsive === true && viewMode !== "horizon";
  const area = useReaderPageArea(containerRef, zoom, safeArea, fit);
  const base = pageSetupOverride ?? resolveScorePageSetup(score, scoreIndex);
  const autoFit =
    readerView?.responsive &&
    readerView.staffSizeMm === undefined &&
    (viewMode === "reader-page" || viewMode === "reader-spread") &&
    area
      ? readerAutoFit(base.spatiumMm * 4, area, displayList, viewMode, documentGeneration, scoreIndex)
      : undefined;
  const autoFitBase = autoFit ? { ...base, spatiumMm: autoFit.staffSizeMm / 4 } : base;
  const applied = readerView ? applyReaderView(autoFitBase, readerView, viewMode, area) : undefined;
  const resolved = applied && autoFit ? { ...applied, readerAutoFit: autoFit } : applied;
  const key = resolved ? JSON.stringify(resolved) : "";
  const stable = useMemo(() => (key ? (JSON.parse(key) as LayoutPageSetup) : undefined), [key]);
  return stable ?? pageSetupOverride;
}

const MIN_AUTO_STAFF_SIZE_MM = 1;
const AUTO_FIT_SAFETY = 0.98;

function readerAutoFit(
  baseStaffSizeMm: number,
  area: ReaderPageArea,
  displayList: import("@viritura/renderer").DisplayList | null,
  viewMode: "reader-page" | "reader-spread",
  documentGeneration: number,
  scoreIndex: number,
): NonNullable<LayoutPageSetup["readerAutoFit"]> {
  const previous = displayList?.readerAutoFit;
  const sameLayout =
    previous !== undefined &&
    Math.abs(previous.baseStaffSizeMm - baseStaffSizeMm) < 0.01 &&
    Math.abs(previous.areaWidthMm - area.widthMm) < 0.1 &&
    Math.abs(previous.areaHeightMm - area.heightMm) < 0.1 &&
    previous.documentGeneration === documentGeneration &&
    previous.scoreIndex === scoreIndex &&
    previous.viewMode === viewMode;
  let staffSizeMm = sameLayout ? previous.staffSizeMm : baseStaffSizeMm;

  if (sameLayout && displayList?.pageOverflows?.length) {
    const overflowSp = Math.max(...displayList.pageOverflows.map((page) => page.topOverflowSp + page.bottomOverflowSp));
    const availableMm = Math.max(1, area.heightMm - 2 * readerPageMargin(area, viewMode));
    const overflowMm = overflowSp * (staffSizeMm / 4);
    staffSizeMm = Math.max(
      MIN_AUTO_STAFF_SIZE_MM,
      Math.min(staffSizeMm, (staffSizeMm * availableMm * AUTO_FIT_SAFETY) / (availableMm + overflowMm)),
    );
  }

  return {
    baseStaffSizeMm,
    staffSizeMm,
    areaWidthMm: area.widthMm,
    areaHeightMm: area.heightMm,
    documentGeneration,
    scoreIndex,
    viewMode,
  };
}

function readerPageMargin(area: ReaderPageArea, viewMode: "reader-page" | "reader-spread"): number {
  const width = Math.floor((area.widthMm / (viewMode === "reader-spread" ? 2 : 1)) * 10) / 10;
  const height = Math.floor(area.heightMm * 10) / 10;
  return readerPageMarginMm(width, height);
}
