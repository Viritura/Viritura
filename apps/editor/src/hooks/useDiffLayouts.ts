import { useEffect, useRef, useState } from "react";
import {
  createLayoutService,
  loadMusicFont,
  type DisplayList,
  type LayoutService,
  type ScoreInfo,
} from "@viritura/renderer";
import { applyUseWrittenOverride } from "./useDiffEngineHelpers";
import { fittedExcerptPageWidth, type ExcerptSpacing, type PageLayout } from "../diff/excerptSpacing";

interface DiffLayoutRequest {
  id: number;
  originalText: string;
  modifiedText: string;
  useWritten: boolean | undefined;
  spacing: ExcerptSpacing | undefined;
}

interface DiffLayoutCacheEntry {
  sourceText: string;
  useWritten: boolean | undefined;
  settings: string;
  displayList: DisplayList | null;
}

interface ReferenceBoundsCacheEntry {
  sourceText: string;
  useWritten: boolean | undefined;
  settings: string;
  bounds: NonNullable<DisplayList["measureBounds"]>;
}

interface UseDiffLayoutsOptions {
  originalText: string;
  modifiedText: string;
  useWritten: boolean | undefined;
  oversized: boolean;
  /** Page-mode spacing for an excerpt; omitted for horizon layout of complete documents. */
  spacing?: ExcerptSpacing;
}

interface UseDiffLayoutsResult {
  ready: boolean;
  error: string | null;
  pending: boolean;
  originalDl: DisplayList | null;
  modifiedDl: DisplayList | null;
}

interface DiffLayoutResult {
  request: DiffLayoutRequest;
  originalDl: DisplayList | null;
  modifiedDl: DisplayList | null;
}

const HORIZON: PageLayout = { spatium: 12, pageWidth: 0, pageSetupJson: "" };

function settingsKey(page: PageLayout): string {
  return `${page.spatium}|${page.pageWidth}|${page.pageSetupJson}`;
}

async function computeLayout(
  service: LayoutService,
  json: string,
  page: PageLayout,
  scoreView = false,
): Promise<DisplayList | null> {
  if (!json) return null;
  const info: ScoreInfo = await service.getScoreInfo(json);
  const setup = page.pageSetupJson || undefined;
  // The editor lays a score with MNX score views out through its first view, including authored system layouts.
  if (scoreView && info.scoreCount > 0)
    return service.engine.computeFullScoreLayout(json, page.spatium, page.pageWidth, setup, 0);
  return info.partCount === 1
    ? service.engine.computeLayout(json, 0, page.spatium, page.pageWidth, setup)
    : service.engine.computeFullScoreLayout(json, page.spatium, page.pageWidth, setup);
}

function findCachedLayout(
  cache: DiffLayoutCacheEntry | null,
  sourceText: string,
  useWritten: boolean | undefined,
  settings: string,
): DisplayList | null | undefined {
  return cache?.sourceText === sourceText && cache.useWritten === useWritten && cache.settings === settings
    ? cache.displayList
    : undefined;
}

function layoutInput(sourceText: string, useWritten: boolean | undefined): string {
  return useWritten === undefined ? sourceText : applyUseWrittenOverride(sourceText, useWritten);
}

async function computeOrReuseLayout(
  service: LayoutService,
  sourceText: string,
  useWritten: boolean | undefined,
  page: PageLayout,
  cached: DisplayList | null | undefined,
): Promise<DisplayList | null> {
  if (cached !== undefined) return cached;
  return computeLayout(service, layoutInput(sourceText, useWritten), page);
}

/**
 * Resolve the page width shared by both excerpt sides: the reference score's
 * justified measure widths, starting from the excerpt's own system prefix.
 * Falls back to the real page width when the measures cannot be matched.
 */
async function fitExcerptPage(
  service: LayoutService,
  request: DiffLayoutRequest,
  spacing: ExcerptSpacing,
  referenceCache: { current: ReferenceBoundsCacheEntry | null },
): Promise<PageLayout> {
  const settings = settingsKey(spacing.page);
  const cached = referenceCache.current;
  let bounds =
    cached?.sourceText === spacing.referenceText &&
    cached.useWritten === request.useWritten &&
    cached.settings === settings
      ? cached.bounds
      : undefined;
  if (!bounds) {
    const reference = await computeLayout(
      service,
      layoutInput(spacing.referenceText, request.useWritten),
      spacing.page,
      true,
    );
    bounds = reference?.measureBounds ?? [];
    referenceCache.current = {
      sourceText: spacing.referenceText,
      useWritten: request.useWritten,
      settings,
      bounds,
    };
  }
  const probe = await computeLayout(
    service,
    layoutInput(request.originalText || request.modifiedText, request.useWritten),
    spacing.excerptPage,
  );
  const pageWidth = probe && fittedExcerptPageWidth(bounds, spacing.measures, probe, spacing.marginRight);
  return pageWidth ? { ...spacing.excerptPage, pageWidth } : spacing.excerptPage;
}

function isCurrentRequest(disposed: boolean, request: DiffLayoutRequest, latestRequestId: number): boolean {
  return !disposed && request.id === latestRequestId;
}

/**
 * Runs Review's two full-score layouts off the UI thread. Requests are
 * latest-wins: one pair may be in flight and one newer pair may be pending,
 * preventing rapid history clicks from building an uncancellable worker queue.
 */
export function useDiffLayouts({
  originalText,
  modifiedText,
  useWritten,
  oversized,
  spacing,
}: UseDiffLayoutsOptions): UseDiffLayoutsResult {
  const [ready, setReady] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<DiffLayoutResult | null>(null);
  const serviceRef = useRef<LayoutService | null>(null);
  const pendingRef = useRef<DiffLayoutRequest | null>(null);
  const layoutCacheRef = useRef<DiffLayoutCacheEntry | null>(null);
  const referenceCacheRef = useRef<ReferenceBoundsCacheEntry | null>(null);
  const runningRef = useRef(false);
  const requestIdRef = useRef(0);
  const drainRef = useRef<() => void>(() => undefined);

  useEffect(() => {
    let disposed = false;
    let service: LayoutService;
    try {
      service = createLayoutService(false);
    } catch (error) {
      console.error("Review layout worker could not be created:", error);
      setError("The score preview could not start.");
      return;
    }
    serviceRef.current = service;

    void Promise.all([service.ready, loadMusicFont()])
      .then(([workerReady]) => {
        if (disposed) return;
        if (!workerReady) throw new Error("Review layout worker did not initialize.");
        setReady(true);
        drainRef.current();
      })
      .catch((error: unknown) => {
        if (disposed) return;
        console.error("Review layout initialization failed:", error);
        setError("The score preview could not start.");
      });

    const drain = async (): Promise<void> => {
      if (disposed || runningRef.current || !service.isReady()) return;
      const request = pendingRef.current;
      if (!request) return;
      pendingRef.current = null;
      runningRef.current = true;
      setError(null);

      try {
        const page = request.spacing
          ? await fitExcerptPage(service, request, request.spacing, referenceCacheRef)
          : HORIZON;
        if (!isCurrentRequest(disposed, request, requestIdRef.current)) return;
        const settings = settingsKey(page);
        const cached = layoutCacheRef.current;
        const sameLayoutInput = request.originalText === request.modifiedText;
        const cachedOriginal = findCachedLayout(cached, request.originalText, request.useWritten, settings);
        const cachedModified = findCachedLayout(cached, request.modifiedText, request.useWritten, settings);
        const nextOriginal = await computeOrReuseLayout(
          service,
          request.originalText,
          request.useWritten,
          page,
          cachedOriginal,
        );
        if (!isCurrentRequest(disposed, request, requestIdRef.current)) return;
        const nextModified = sameLayoutInput
          ? nextOriginal
          : await computeOrReuseLayout(service, request.modifiedText, request.useWritten, page, cachedModified);
        if (!isCurrentRequest(disposed, request, requestIdRef.current)) return;
        setResult({ request, originalDl: nextOriginal, modifiedDl: nextModified });
        layoutCacheRef.current = {
          sourceText: request.modifiedText,
          useWritten: request.useWritten,
          settings,
          displayList: nextModified,
        };
      } catch (error) {
        if (isCurrentRequest(disposed, request, requestIdRef.current)) {
          console.error("Review score layout failed:", error);
          setError("This score excerpt could not be rendered.");
        }
      } finally {
        runningRef.current = false;
        if (!disposed && pendingRef.current) void drain();
      }
    };
    drainRef.current = () => void drain();

    return () => {
      disposed = true;
      pendingRef.current = null;
      drainRef.current = () => undefined;
      service.dispose();
      serviceRef.current = null;
    };
  }, []);

  useEffect(() => {
    const id = ++requestIdRef.current;
    setResult(null);
    if (oversized) {
      pendingRef.current = null;
      layoutCacheRef.current = null;
      referenceCacheRef.current = null;
      return;
    }
    pendingRef.current = { id, originalText, modifiedText, useWritten, spacing };

    queueMicrotask(() => drainRef.current());
  }, [originalText, modifiedText, useWritten, oversized, spacing]);

  const current =
    result?.request.originalText === originalText &&
    result.request.modifiedText === modifiedText &&
    result.request.useWritten === useWritten &&
    result.request.spacing === spacing &&
    !oversized
      ? result
      : null;
  return {
    ready,
    error,
    pending: !current && !oversized && (originalText !== "" || modifiedText !== ""),
    originalDl: current?.originalDl ?? null,
    modifiedDl: current?.modifiedDl ?? null,
  };
}
