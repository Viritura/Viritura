import { markPerformance, measurePerformance } from "@viritura/renderer";
import { useEffect, useRef } from "react";
import { toast } from "sonner";
import type { DisplayList, PatchInfo, PerfTracker, ScoreInfo, SpatialIndex } from "@viritura/renderer";
import { buildEnrichedSpatialIndex } from "../../store/enrichSpatialIndex";
import type { PageSetup, Score } from "@viritura/core";
import { serializeMnx } from "@viritura/format";
import { beginBackgroundTask, endBackgroundTask } from "../../store/backgroundTaskStore";
import { tryRelayoutScoreView } from "./computeDisplayList";
import { runFastLayoutAndPaint } from "./fastLayout";
import { contentSizeForMode, scoreViewRelayoutKey } from "./initialLoad";
import type { LayoutBackend } from "./layoutBackend";
import { scoreInfoFromScore } from "./scoreInfo";
import type { WriteViewMode as ViewMode } from "@viritura/ui";

interface FastLayoutCallbackArgs {
  wasmReady: boolean;
  computeDisplayList: (
    mnxJson: string,
    info: ScoreInfo,
    scoreIdx: number,
    patchInfo?: PatchInfo,
    scoreOverride?: Score | null,
  ) => Promise<DisplayList>;
  selectedScoreIndex: number;
  perfTrackerRef: { current: PerfTracker };
  cachedScoreInfoRef: { current: ScoreInfo | null };
  displayListRef: { current: DisplayList | null };
  displayListVersionRef: { current: number };
  spatialIndexRef: { current: SpatialIndex | null };
  docScoreRef: { current: Score | null };
  paintNowRef: { current: (forceDirect?: boolean) => void };
  onDisplayListCommit: () => void;
  lastFastPaintedJsonRef: { current: string };
  /** JSON currently being laid out off-thread. Set synchronously so the
   *  mnxJson useEffect doesn't double-apply the same edit while the worker
   *  layout is still in flight. */
  pendingFastJsonRef: { current: string };
  lastInitialLoadJsonRef: { current: string };
  /** Starts the canvas's full initial load for a newly loaded document and
   *  resolves once it has committed. */
  initialLoadRef: { current: ((json: string) => Promise<void>) | null };
}

/**
 * Wire the synchronous fast-layout callback onto the global perf tracker.
 * `DocumentContext.updateScore` calls this BEFORE React state updates so the
 * canvas repaints as soon as the (off-thread) layout resolves, eliminating the
 * ~32 ms react-schedule gap that the useEffect fallback path incurs.
 */
export function useFastLayoutCallback(args: FastLayoutCallbackArgs): void {
  const {
    wasmReady,
    computeDisplayList,
    selectedScoreIndex,
    perfTrackerRef,
    cachedScoreInfoRef,
    displayListRef,
    displayListVersionRef,
    spatialIndexRef,
    docScoreRef,
    paintNowRef,
    onDisplayListCommit,
    lastFastPaintedJsonRef,
    pendingFastJsonRef,
    lastInitialLoadJsonRef,
    initialLoadRef,
  } = args;

  useEffect(() => {
    const perf = perfTrackerRef.current;
    // Worker calls are uncancellable. Sequence every callback invocation so a
    // reset/new request supersedes the old result even when the serialized JSON
    // is identical (or only selectedScoreIndex changed).
    let latestRequestId = 0;
    perf.fastLayoutCallback = (json: string, patchInfo?: PatchInfo, documentLoad?: boolean) => {
      if (!wasmReady) return;
      const startInitialLoad = initialLoadRef.current;
      if (documentLoad && startInitialLoad) {
        // A new document supersedes any in-flight edit of the previous one.
        latestRequestId += 1;
        return startInitialLoad(json);
      }
      const cachedScoreInfo = cachedScoreInfoRef.current;
      if (!cachedScoreInfo) return;
      const capturedScore = docScoreRef.current;
      // A full layout may follow a structural change (parts or score views
      // added or removed), so route it from the model it lays out.
      const capturedScoreInfo =
        patchInfo === undefined && capturedScore ? scoreInfoFromScore(capturedScore) : cachedScoreInfo;
      cachedScoreInfoRef.current = capturedScoreInfo;
      // Undo may restore the original JSON while this edit mutates the retained engine score.
      lastInitialLoadJsonRef.current = "";
      const requestId = ++latestRequestId;
      const capturedDocScoreRef = { current: capturedScore };
      // Mark this JSON as in-flight synchronously so the mnxJson useEffect
      // (which runs ~32 ms later, before the worker resolves) skips it instead
      // of laying out — and patching — the same edit a second time.
      pendingFastJsonRef.current = json;
      markPerformance("viritura:fast-effect-start");
      try {
        measurePerformance("viritura:react-schedule", "viritura:setState-done", "viritura:fast-effect-start");
      } catch {
        /* ignore */
      }
      // Return the layout promise so the caller (the document store's layout
      // coalescer) can fire the next queued edit only once this one has
      // resolved — collapsing a fast-typed burst onto the single worker.
      return (async () => {
        let committed = false;
        try {
          await runFastLayoutAndPaint({
            json,
            computeDisplayList: (j, pi) =>
              computeDisplayList(j, capturedScoreInfo, selectedScoreIndex, pi, capturedScore),
            patchInfo,
            shouldCommit: () => {
              committed =
                requestId === latestRequestId &&
                pendingFastJsonRef.current === json &&
                docScoreRef.current === capturedScore;
              return committed;
            },
            displayListRef,
            displayListVersionRef,
            spatialIndexRef,
            docScoreRef: capturedDocScoreRef,
            paintNowRef,
            perfTracker: perf,
            onDisplayListCommit,
          });
          if (committed) lastFastPaintedJsonRef.current = json;
        } catch (err) {
          console.error("[FastLayout] WASM layout error:", err);
          // will fall back to useEffect path
        } finally {
          // Only clear if no newer edit superseded us.
          if (pendingFastJsonRef.current === json) pendingFastJsonRef.current = "";
        }
      })();
    };
    return () => {
      latestRequestId += 1;
      perf.fastLayoutCallback = null;
    };
  }, [wasmReady, computeDisplayList, selectedScoreIndex, onDisplayListCommit, lastInitialLoadJsonRef, initialLoadRef]);
}

interface SecondaryRelayoutArgs {
  mnxJson: string;
  selectedScoreIndex: number;
  viewMode: ViewMode;
  computeDisplayList: (mnxJson: string, info: ScoreInfo, scoreIdx: number) => Promise<DisplayList>;
  getScoreInfo: (mnxJson: string) => Promise<ScoreInfo>;
  cachedScoreInfoRef: { current: ScoreInfo | null };
  displayListRef: { current: DisplayList | null };
  displayListVersionRef: { current: number };
  spatialIndexRef: { current: SpatialIndex | null };
  docScoreRef: { current: Score | null };
  paintNowRef: { current: (forceDirect?: boolean) => void };
  setContentSize?: (size: { width: number; height: number }) => void;
  setDisplayListVersion: (updater: (v: number) => number) => void;
  /** True for the debug-toggle path (forces engine cache invalidation, no contentSize update). */
  forceDirectPaint?: boolean;
  /** Pre-computed display list (fast layout-switch path). When provided, skips
   *  the full `computeDisplayList` call (which re-parses the MNX JSON). */
  precomputedDisplayList?: DisplayList | null;
  /** Returns true if a newer relayout has superseded this one. Checked after the
   *  async layout resolves; when stale, the result is discarded instead of
   *  committed so it can't clobber the current view. */
  isStale?: () => boolean;
  onLayoutCommitted?: () => void;
}

/**
 * Shared helper for the three secondary relayout effects (score-definition
 * change, container-width change, spacing-debug toggle). Computes a fresh
 * display list, rebuilds the spatial index, optionally updates contentSize,
 * bumps the version, and force-repaints.
 */
export async function runSecondaryRelayout(args: SecondaryRelayoutArgs): Promise<void> {
  const {
    mnxJson,
    selectedScoreIndex,
    viewMode,
    computeDisplayList,
    getScoreInfo,
    cachedScoreInfoRef,
    displayListRef,
    displayListVersionRef,
    spatialIndexRef,
    docScoreRef,
    paintNowRef,
    setContentSize,
    setDisplayListVersion,
    forceDirectPaint,
    precomputedDisplayList,
  } = args;
  if (args.isStale?.()) return;
  const info = cachedScoreInfoRef.current ?? (await getScoreInfo(mnxJson));
  if (args.isStale?.()) return;
  const displayList = precomputedDisplayList ?? (await computeDisplayList(mnxJson, info, selectedScoreIndex));
  // A newer view switch may have started while the worker was busy. Committing
  // this now would paint a stale layout (commonly snapping back to the full
  // score), so drop it and let the latest relayout own the display list.
  if (args.isStale?.()) {
    return;
  }
  const spatialIndex = buildEnrichedSpatialIndex(displayList, docScoreRef.current);
  if (args.isStale?.()) {
    return;
  }
  displayListRef.current = displayList;
  spatialIndexRef.current = spatialIndex;
  if (setContentSize) {
    setContentSize(contentSizeForMode(displayList, viewMode));
  }
  args.onLayoutCommitted?.();
  displayListVersionRef.current += 1;
  setDisplayListVersion((v) => v + 1);
  requestAnimationFrame(() => {
    if (displayListRef.current !== displayList) return;
    paintNowRef.current(forceDirectPaint ?? false);
  });
}

interface ScoreViewRelayoutArgs {
  selectedScoreIndex: number;
  scoreDefinitions: string[];
  wasmReady: boolean;
  mnxJson: string;
  viewMode: ViewMode;
  selectedPartIds: string[] | undefined;
  expandedCondensingStaves: Set<string> | undefined;
  computeDisplayList: SecondaryRelayoutArgs["computeDisplayList"];
  backendRef: { current: LayoutBackend | null };
  docScoreRef: { current: Score | null };
  publishedScore: Score | null;
  pageSetupRef: { current: PageSetup };
  pageSetupOverride?: PageSetup;
  sourcePartIndex?: number;
  useWrittenOverride?: boolean;
  cachedScoreInfoRef: { current: ScoreInfo | null };
  displayListRef: { current: DisplayList | null };
  displayListVersion: number;
  displayListVersionRef: { current: number };
  spatialIndexRef: { current: SpatialIndex | null };
  paintNowRef: { current: (forceDirect?: boolean) => void };
  lastRelayoutKeyRef: { current: string };
  lastRelayoutJsonRef: { current: string };
  pendingRelayoutControllerRef: { current: AbortController | null };
  setContentSize: (size: { width: number; height: number }) => void;
  setDisplayListVersion: (updater: (version: number) => number) => void;
  onLayoutCommitted?: (key: string) => void;
  blocking?: boolean;
  onLayoutError?: (message: string) => void;
}

export function useScoreViewRelayout(args: ScoreViewRelayoutArgs): void {
  const switchQueueRef = useRef<Promise<void>>(Promise.resolve());
  useEffect(
    () => () => {
      args.pendingRelayoutControllerRef.current?.abort();
      args.pendingRelayoutControllerRef.current = null;
      args.lastRelayoutKeyRef.current = "";
    },
    [],
  );
  const {
    selectedScoreIndex,
    scoreDefinitions,
    wasmReady,
    mnxJson,
    viewMode,
    selectedPartIds,
    expandedCondensingStaves,
    computeDisplayList,
    backendRef,
    docScoreRef,
    pageSetupRef,
    pageSetupOverride,
    sourcePartIndex,
    useWrittenOverride,
    cachedScoreInfoRef,
    displayListRef,
    displayListVersion,
    displayListVersionRef,
    spatialIndexRef,
    paintNowRef,
    lastRelayoutKeyRef,
    lastRelayoutJsonRef,
    setContentSize,
    setDisplayListVersion,
  } = args;

  useEffect(() => {
    if (!wasmReady || !mnxJson) return;
    const backend = backendRef.current;
    if (!backend || !displayListRef.current) return;
    const relayoutKey = scoreViewRelayoutKey(
      selectedScoreIndex,
      viewMode,
      scoreDefinitions,
      selectedPartIds,
      expandedCondensingStaves,
      pageSetupOverride,
      sourcePartIndex,
      useWrittenOverride,
    );
    if (lastRelayoutKeyRef.current === relayoutKey) {
      const displayList = displayListRef.current;
      if (displayList) setContentSize(contentSizeForMode(displayList, viewMode));
      return;
    }

    args.pendingRelayoutControllerRef.current?.abort();
    const controller = new AbortController();
    args.pendingRelayoutControllerRef.current = controller;
    const isStale = () => controller.signal.aborted || docScoreRef.current !== requestedScore;
    const requestedScore = docScoreRef.current;
    // Neither the published JSON nor the retained worker score is guaranteed
    // to include the coalescer's trailing edit yet.
    const hasPendingEdits = requestedScore !== args.publishedScore;
    const layoutJson = hasPendingEdits && requestedScore ? JSON.stringify(serializeMnx(requestedScore)) : mnxJson;
    const task = beginBackgroundTask("Switching score view", args.blocking ?? true);
    controller.signal.addEventListener("abort", () => endBackgroundTask(task), { once: true });
    // Only the latest queued switch starts expensive work. An in-flight WASM
    // call must finish so the retained engine and patch chain remain consistent.
    const operation = switchQueueRef.current.then(async () => {
      if (isStale()) return;
      await (
        hasPendingEdits
          ? Promise.resolve(null)
          : tryRelayoutScoreView({
              scoreIdx: selectedScoreIndex,
              viewMode,
              selectedPartIds,
              expandedCondensingStaves,
              score: docScoreRef.current,
              engine: backend,
              pageSetupRef,
              pageSetupOverride,
              sourcePartIndex,
              useWrittenOverride,
            })
      )
        .then((precomputedDisplayList) => {
          if (isStale()) return;
          return runSecondaryRelayout({
            mnxJson: layoutJson,
            selectedScoreIndex,
            viewMode,
            computeDisplayList,
            getScoreInfo: (json) => backend.getScoreInfo(json),
            cachedScoreInfoRef,
            displayListRef,
            displayListVersionRef,
            spatialIndexRef,
            docScoreRef,
            paintNowRef,
            setContentSize,
            setDisplayListVersion,
            forceDirectPaint: true,
            precomputedDisplayList,
            isStale,
            onLayoutCommitted: () => args.onLayoutCommitted?.(relayoutKey),
          });
        })
        .then(() => {
          if (isStale()) return;
          return new Promise<void>((resolve) => {
            const frame = requestAnimationFrame(() => {
              controller.signal.removeEventListener("abort", cancel);
              resolve();
            });
            const cancel = () => {
              cancelAnimationFrame(frame);
              resolve();
            };
            controller.signal.addEventListener("abort", cancel, { once: true });
          });
        });
    });
    switchQueueRef.current = operation
      .catch((error: unknown) => {
        if (controller.signal.aborted) return;
        lastRelayoutKeyRef.current = "";
        const message = error instanceof Error ? error.message : String(error);
        console.error("[Layout] Score view switch failed:", error);
        toast.error("Could not switch score view", { description: message });
        args.onLayoutError?.(message);
      })
      .finally(() => {
        endBackgroundTask(task);
        if (args.pendingRelayoutControllerRef.current === controller) {
          args.pendingRelayoutControllerRef.current = null;
        }
      });
    lastRelayoutKeyRef.current = relayoutKey;
    lastRelayoutJsonRef.current = mnxJson;
  }, [
    selectedScoreIndex,
    scoreDefinitions,
    wasmReady,
    mnxJson,
    computeDisplayList,
    viewMode,
    selectedPartIds,
    expandedCondensingStaves,
    pageSetupOverride,
    sourcePartIndex,
    useWrittenOverride,
    displayListVersion,
  ]);
}
