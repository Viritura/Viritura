import { useEffect, useMemo, useState, type RefObject } from "react";
import { resolveScorePageSetup, type PageSetup, type Score } from "@viritura/core";
import type { WriteViewMode as ViewMode } from "@viritura/ui";
import { applyReaderView, type LayoutPageSetup, type ReaderPageArea, type ReaderViewSettings } from "../../readerView";
import { PX_PER_MM } from "./constants";

/** Matches the margin `fitScoreView` keeps around a fitted page. */
const FIT_MARGIN_PX = 24;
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
  const widthPx = Math.max(1, size.width - left - right - FIT_MARGIN_PX * 2);
  const heightPx = Math.max(1, size.height - top - bottom - FIT_MARGIN_PX * 2);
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
  const { readerView, pageSetupOverride, score, scoreIndex, viewMode, containerRef, zoom, safeArea } = args;
  const fit = readerView?.fitToWindow === true && viewMode !== "horizon";
  const area = useReaderPageArea(containerRef, zoom, safeArea, fit);
  const resolved = readerView
    ? applyReaderView(pageSetupOverride ?? resolveScorePageSetup(score, scoreIndex), readerView, viewMode, area)
    : undefined;
  const key = resolved ? JSON.stringify(resolved) : "";
  const stable = useMemo(() => (key ? (JSON.parse(key) as LayoutPageSetup) : undefined), [key]);
  return stable ?? pageSetupOverride;
}
