import { useEffect, useRef, useState } from "react";
import {
  createLayoutService,
  loadMusicFont,
  type DisplayList,
  type LayoutService,
  type ScoreInfo,
} from "@viritura/renderer";
import { applyUseWrittenOverride } from "./useDiffEngineHelpers";

interface DiffLayoutRequest {
  id: number;
  originalText: string;
  modifiedText: string;
  useWritten: boolean | undefined;
}

interface DiffLayoutCacheEntry {
  sourceText: string;
  useWritten: boolean | undefined;
  displayList: DisplayList | null;
}

interface UseDiffLayoutsOptions {
  originalText: string;
  modifiedText: string;
  useWritten: boolean | undefined;
  oversized: boolean;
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

async function computeLayout(service: LayoutService, json: string): Promise<DisplayList | null> {
  if (!json) return null;
  const info: ScoreInfo = await service.getScoreInfo(json);
  return info.partCount === 1
    ? service.engine.computeLayout(json, 0, 12, 0)
    : service.engine.computeFullScoreLayout(json, 12, 0);
}

function findCachedLayout(
  cache: DiffLayoutCacheEntry | null,
  sourceText: string,
  useWritten: boolean | undefined,
): DisplayList | null | undefined {
  return cache?.sourceText === sourceText && cache.useWritten === useWritten ? cache.displayList : undefined;
}

async function computeOrReuseLayout(
  service: LayoutService,
  sourceText: string,
  useWritten: boolean | undefined,
  cached: DisplayList | null | undefined,
): Promise<DisplayList | null> {
  if (cached !== undefined) return cached;
  const json = useWritten === undefined ? sourceText : applyUseWrittenOverride(sourceText, useWritten);
  return computeLayout(service, json);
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
}: UseDiffLayoutsOptions): UseDiffLayoutsResult {
  const [ready, setReady] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<DiffLayoutResult | null>(null);
  const serviceRef = useRef<LayoutService | null>(null);
  const pendingRef = useRef<DiffLayoutRequest | null>(null);
  const layoutCacheRef = useRef<DiffLayoutCacheEntry | null>(null);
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
        const cached = layoutCacheRef.current;
        const sameLayoutInput = request.originalText === request.modifiedText;
        const cachedOriginal = findCachedLayout(cached, request.originalText, request.useWritten);
        const cachedModified = findCachedLayout(cached, request.modifiedText, request.useWritten);
        const nextOriginal = await computeOrReuseLayout(
          service,
          request.originalText,
          request.useWritten,
          cachedOriginal,
        );
        if (!isCurrentRequest(disposed, request, requestIdRef.current)) return;
        const nextModified = sameLayoutInput
          ? nextOriginal
          : await computeOrReuseLayout(service, request.modifiedText, request.useWritten, cachedModified);
        if (!isCurrentRequest(disposed, request, requestIdRef.current)) return;
        setResult({ request, originalDl: nextOriginal, modifiedDl: nextModified });
        layoutCacheRef.current = {
          sourceText: request.modifiedText,
          useWritten: request.useWritten,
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
      return;
    }
    pendingRef.current = { id, originalText, modifiedText, useWritten };

    queueMicrotask(() => drainRef.current());
  }, [originalText, modifiedText, useWritten, oversized]);

  const current =
    result?.request.originalText === originalText &&
    result.request.modifiedText === modifiedText &&
    result.request.useWritten === useWritten &&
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
