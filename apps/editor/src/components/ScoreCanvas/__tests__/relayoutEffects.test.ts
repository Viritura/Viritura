import { renderHook, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  PatchReconstructor,
  EMPTY_LAYOUT_METRICS,
  PerfTracker,
  SpatialIndex,
  type DecodedFrame,
  type DisplayList,
  type Placement,
  type ScoreInfo,
} from "@viritura/renderer";
import { DEFAULT_PART_PAGE_SETUP, type Score } from "@viritura/core";
import { serializeMnx } from "@viritura/format";

import { runFastLayoutAndPaint } from "../fastLayout";
import { runSecondaryRelayout, useFastLayoutCallback, useScoreViewRelayout } from "../relayoutEffects";
import type { LayoutBackend } from "../layoutBackend";
import { useBackgroundTaskStore } from "../../../store/backgroundTaskStore";

const SCORE_INFO = {
  partCount: 1,
  partNames: ["Piano"],
  measureCount: 1,
  layoutCount: 1,
  scoreCount: 1,
  scoreNames: ["Score"],
} satisfies ScoreInfo;

function displayList(id: string, x: number): DisplayList {
  return {
    commands: [],
    width: 800,
    height: 1000,
    elementBboxes: [{ elementId: id, bbox: { x, y: 100, width: 10, height: 10 } }],
  };
}

function scoreWithPart(id: string): Score {
  return {
    mnx: { version: 1 },
    global: { measures: [{ time: { count: 4, unit: 4 } }] },
    parts: [{ id, measures: [{ sequences: [{ content: [] }] }] }],
  };
}

function deferred<T>(): {
  promise: Promise<T>;
  resolve: (value: T) => void;
  reject: (reason?: unknown) => void;
} {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

async function flushMicrotasks(): Promise<void> {
  await Promise.resolve();
  await Promise.resolve();
}

function installAnimationFrameQueue(): Array<FrameRequestCallback> {
  const callbacks: Array<FrameRequestCallback> = [];
  vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) => {
    callbacks.push(callback);
    return callbacks.length;
  });
  return callbacks;
}

function runNextFrame(callbacks: Array<FrameRequestCallback>): void {
  const callback = callbacks.shift();
  expect(callback).toBeDefined();
  callback!(performance.now());
}

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  useBackgroundTaskStore.setState({ tasks: [] });
});

describe("runFastLayoutAndPaint", () => {
  it("consumes an unpainted patch before the next frame reuses its fresh segment", async () => {
    const reconstructor = new PatchReconstructor();
    const frame = (placement: Placement): DecodedFrame => ({
      kind: "patch",
      patch: {
        width: 800,
        height: 1000,
        galleyOffsetY: 0,
        pages: [],
        prefix: { commands: [], width: 800, height: 1000 },
        overlay: { commands: [], width: 800, height: 1000 },
        placements: [placement],
      },
    });
    const initial = reconstructor.apply(frame({ kind: "fresh", segment: displayList("note", 80) }), true);
    const spatialIndexRef = { current: SpatialIndex.fromDisplayList(initial) };
    const paint = vi.fn();
    const refs = {
      displayListRef: { current: initial },
      spatialIndexRef,
      displayListVersionRef: { current: 0 },
      docScoreRef: { current: null },
      paintNowRef: { current: paint },
      perfTracker: new PerfTracker(),
    };
    await runFastLayoutAndPaint({
      ...refs,
      json: "",
      computeDisplayList: async () =>
        reconstructor.apply(frame({ kind: "fresh", segment: displayList("note", 240) }), true),
      shouldCommit: () => false,
    });
    expect(paint).not.toHaveBeenCalled();
    expect(spatialIndexRef.current.hitTest(85, 105)).toBe("note");
    await runFastLayoutAndPaint({
      ...refs,
      json: "",
      computeDisplayList: async () => reconstructor.apply(frame({ kind: "reuse", prevIndex: 0, dx: 0, dy: 0 }), true),
    });
    expect(spatialIndexRef.current.hitTest(245, 105)).toBe("note");
    expect(spatialIndexRef.current.hitTest(85, 105)).toBeNull();
    expect(paint).toHaveBeenCalledOnce();
  });

  it("commits current hit targets with the newly painted display list", async () => {
    vi.useFakeTimers();
    vi.stubGlobal("cancelAnimationFrame", vi.fn());
    const nextDisplayList = displayList("next", 240);
    const spatialIndexRef = { current: {} as SpatialIndex | null };
    const paintNow = vi.fn();
    const onDisplayListCommit = vi.fn();
    const frames = installAnimationFrameQueue();
    let deliver!: () => void;
    vi.stubGlobal(
      "MessageChannel",
      class {
        port1 = {
          set onmessage(callback: () => void) {
            deliver = callback;
          },
          close: vi.fn(),
        };
        port2 = { postMessage: vi.fn(), close: vi.fn() };
      },
    );

    await runFastLayoutAndPaint({
      json: "{}",
      computeDisplayList: vi.fn().mockResolvedValue(nextDisplayList),
      displayListRef: { current: displayList("previous", 80) },
      displayListVersionRef: { current: 0 },
      spatialIndexRef,
      docScoreRef: { current: null },
      paintNowRef: { current: paintNow },
      perfTracker: new PerfTracker(),
      onDisplayListCommit,
    });

    expect(spatialIndexRef.current?.hitTest(245, 105)).toBe("next");
    expect(spatialIndexRef.current?.hitTest(85, 105)).toBeNull();
    expect(paintNow).toHaveBeenCalledTimes(1);
    expect(onDisplayListCommit).not.toHaveBeenCalled();
    runNextFrame(frames);
    expect(onDisplayListCommit).not.toHaveBeenCalled();
    deliver();
    expect(onDisplayListCommit).toHaveBeenCalledOnce();
  });

  it("replaces stale targets without an intermediate empty index", async () => {
    vi.useFakeTimers();
    vi.stubGlobal("cancelAnimationFrame", vi.fn());
    const nextDisplayList = displayList("next", 240);
    const spatialIndexRef = { current: {} as SpatialIndex | null };
    const paintNow = vi.fn();

    await runFastLayoutAndPaint({
      json: "{}",
      computeDisplayList: vi.fn().mockResolvedValue(nextDisplayList),
      displayListRef: { current: displayList("previous", 80) },
      displayListVersionRef: { current: 0 },
      spatialIndexRef,
      docScoreRef: { current: null },
      paintNowRef: { current: paintNow },
      perfTracker: new PerfTracker(),
    });

    expect(spatialIndexRef.current?.hitTest(245, 105)).toBe("next");
    expect(paintNow).toHaveBeenCalledTimes(1);
  });
});

describe("useFastLayoutCallback", () => {
  it("drops a stale deferred paint, drains the latest edit, and keeps current hit targets until final commit", async () => {
    vi.useFakeTimers();
    vi.stubGlobal("cancelAnimationFrame", vi.fn());
    const frames = installAnimationFrameQueue();
    let deliver!: () => void;
    vi.stubGlobal(
      "MessageChannel",
      class {
        port1 = {
          set onmessage(callback: () => void) {
            deliver = callback;
          },
          close: vi.fn(),
        };
        port2 = { postMessage: vi.fn(), close: vi.fn() };
      },
    );
    const scoreA = scoreWithPart("a");
    const scoreB = scoreWithPart("b");
    const firstLayout = deferred<DisplayList>();
    const finalLayout = deferred<DisplayList>();
    const computeDisplayList = vi
      .fn()
      .mockImplementationOnce((_json, _info, _scoreIdx, _patchInfo, capturedScore) => {
        expect(capturedScore).toBe(scoreA);
        return firstLayout.promise;
      })
      .mockImplementationOnce((_json, _info, _scoreIdx, _patchInfo, capturedScore) => {
        expect(capturedScore).toBe(scoreB);
        return finalLayout.promise;
      });
    const perfTracker = new PerfTracker();
    const paintedDisplayList = displayList("painted", 80);
    const finalDisplayList = displayList("final", 240);
    const displayListRef = { current: paintedDisplayList as DisplayList | null };
    const spatialIndexRef = { current: SpatialIndex.fromDisplayList(paintedDisplayList) as SpatialIndex | null };
    const docScoreRef = { current: scoreA as Score | null };
    const paintNow = vi.fn();
    const lastFastPaintedJsonRef = { current: "" };
    const pendingFastJsonRef = { current: "" };
    let loading = true;
    const onDisplayListCommit = vi.fn(() => {
      loading = false;
    });
    const lastInitialLoadJsonRef = { current: "initial" };

    renderHook(() =>
      useFastLayoutCallback({
        wasmReady: true,
        computeDisplayList,
        selectedScoreIndex: 0,
        perfTrackerRef: { current: perfTracker },
        cachedScoreInfoRef: { current: SCORE_INFO },
        displayListRef,
        displayListVersionRef: { current: 0 },
        spatialIndexRef,
        docScoreRef,
        paintNowRef: { current: paintNow },
        onDisplayListCommit,
        lastFastPaintedJsonRef,
        pendingFastJsonRef,
        lastInitialLoadJsonRef,
        initialLoadRef: { current: null },
      }),
    );

    const firstPaint = perfTracker.fastLayoutCallback?.("first");
    expect(lastInitialLoadJsonRef.current).toBe("");
    expect(pendingFastJsonRef.current).toBe("first");
    docScoreRef.current = scoreB;
    firstLayout.resolve(displayList("stale", 160));
    await firstPaint;

    expect(displayListRef.current).toBe(paintedDisplayList);
    expect(spatialIndexRef.current?.hitTest(85, 105)).toBe("painted");
    expect(spatialIndexRef.current?.hitTest(165, 105)).toBeNull();
    expect(lastFastPaintedJsonRef.current).toBe("");
    expect(paintNow).not.toHaveBeenCalled();
    expect(onDisplayListCommit).not.toHaveBeenCalled();
    expect(loading).toBe(true);

    const finalPaint = perfTracker.fastLayoutCallback?.("final");
    finalLayout.resolve(finalDisplayList);
    await finalPaint;

    expect(displayListRef.current).toBe(finalDisplayList);
    expect(spatialIndexRef.current?.hitTest(245, 105)).toBe("final");
    expect(spatialIndexRef.current?.hitTest(85, 105)).toBeNull();
    expect(lastFastPaintedJsonRef.current).toBe("final");
    expect(pendingFastJsonRef.current).toBe("");
    expect(paintNow).toHaveBeenCalledOnce();
    expect(onDisplayListCommit).not.toHaveBeenCalled();
    runNextFrame(frames);
    deliver();
    expect(onDisplayListCommit).toHaveBeenCalledOnce();
    expect(loading).toBe(false);
  });

  it("clears pending fast layout state after an error so queued edits can drain", async () => {
    const computeError = new Error("layout failed");
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const perfTracker = new PerfTracker();
    const lastFastPaintedJsonRef = { current: "" };
    const pendingFastJsonRef = { current: "" };

    renderHook(() =>
      useFastLayoutCallback({
        wasmReady: true,
        computeDisplayList: vi.fn().mockRejectedValue(computeError),
        selectedScoreIndex: 0,
        perfTrackerRef: { current: perfTracker },
        cachedScoreInfoRef: { current: SCORE_INFO },
        displayListRef: { current: null },
        displayListVersionRef: { current: 0 },
        spatialIndexRef: { current: null },
        docScoreRef: { current: scoreWithPart("error") },
        paintNowRef: { current: vi.fn() },
        onDisplayListCommit: vi.fn(),
        lastFastPaintedJsonRef,
        pendingFastJsonRef,
        lastInitialLoadJsonRef: { current: "" },
        initialLoadRef: { current: null },
      }),
    );

    await perfTracker.fastLayoutCallback?.("broken");
    await flushMicrotasks();

    expect(pendingFastJsonRef.current).toBe("");
    expect(lastFastPaintedJsonRef.current).toBe("");
    expect(consoleError).toHaveBeenCalledWith("[FastLayout] WASM layout error:", computeError);
  });
  it("hands a newly loaded document to the initial load instead of the fast path", async () => {
    const perfTracker = new PerfTracker();
    const computeDisplayList = vi.fn();
    const initialLoad = vi.fn().mockResolvedValue(undefined);
    renderHook(() =>
      useFastLayoutCallback({
        wasmReady: true,
        computeDisplayList,
        selectedScoreIndex: 0,
        perfTrackerRef: { current: perfTracker },
        cachedScoreInfoRef: { current: SCORE_INFO },
        displayListRef: { current: null },
        displayListVersionRef: { current: 0 },
        spatialIndexRef: { current: null },
        docScoreRef: { current: scoreWithPart("new") },
        paintNowRef: { current: vi.fn() },
        onDisplayListCommit: vi.fn(),
        lastFastPaintedJsonRef: { current: "" },
        pendingFastJsonRef: { current: "" },
        lastInitialLoadJsonRef: { current: "" },
        initialLoadRef: { current: initialLoad },
      }),
    );

    await perfTracker.fastLayoutCallback?.("new document", undefined, true);

    expect(initialLoad).toHaveBeenCalledWith("new document");
    expect(computeDisplayList).not.toHaveBeenCalled();
  });
});

describe("runSecondaryRelayout", () => {
  it("does not start layout when a switch is canceled while reading score metadata", async () => {
    const info = deferred<ScoreInfo>();
    const computeDisplayList = vi.fn();
    const previous = displayList("previous", 80);
    const displayListRef = { current: previous as DisplayList | null };
    let canceled = false;
    const operation = runSecondaryRelayout({
      mnxJson: "{}",
      selectedScoreIndex: 0,
      viewMode: "page",
      computeDisplayList,
      getScoreInfo: () => info.promise,
      cachedScoreInfoRef: { current: null },
      displayListRef,
      displayListVersionRef: { current: 0 },
      spatialIndexRef: { current: null },
      docScoreRef: { current: null },
      paintNowRef: { current: vi.fn() },
      setDisplayListVersion: vi.fn(),
      isStale: () => canceled,
    });
    canceled = true;
    info.resolve(SCORE_INFO);
    await operation;
    expect(computeDisplayList).not.toHaveBeenCalled();
    expect(displayListRef.current).toBe(previous);
  });

  it("clears stale targets, then rebuilds and repaints without a content-size update", async () => {
    const callbacks = installAnimationFrameQueue();
    const nextDisplayList = displayList("next", 240);
    const displayListRef = { current: displayList("previous", 80) as DisplayList | null };
    const spatialIndexRef = { current: {} as SpatialIndex | null };
    const paintNow = vi.fn();

    await runSecondaryRelayout({
      mnxJson: "{}",
      selectedScoreIndex: 0,
      viewMode: "page",
      computeDisplayList: vi.fn(),
      getScoreInfo: vi.fn(),
      cachedScoreInfoRef: { current: SCORE_INFO },
      displayListRef,
      displayListVersionRef: { current: 0 },
      spatialIndexRef,
      docScoreRef: { current: null },
      paintNowRef: { current: paintNow },
      setDisplayListVersion: vi.fn(),
      precomputedDisplayList: nextDisplayList,
    });

    expect(displayListRef.current).toBe(nextDisplayList);
    expect(spatialIndexRef.current?.hitTest(245, 105)).toBe("next");

    runNextFrame(callbacks);
    expect(paintNow).toHaveBeenCalledTimes(1);
    expect(spatialIndexRef.current?.hitTest(245, 105)).toBe("next");
    expect(paintNow).toHaveBeenCalledTimes(1);
  });

  describe("useScoreViewRelayout", () => {
    it("skips superseded queued switches and retires their loading tasks immediately", async () => {
      const callbacks = installAnimationFrameQueue();
      const first = deferred<DisplayList>();
      const last = deferred<DisplayList>();
      const computeDisplayList = vi.fn().mockReturnValueOnce(first.promise).mockReturnValueOnce(last.promise);
      const backend: LayoutBackend = {
        isWorker: true,
        isReady: () => true,
        hasRetainedScore: () => false,
        cacheStats: () => [0, 0],
        layoutMetrics: () => ({ ...EMPTY_LAYOUT_METRICS }),
        getScoreInfo: vi.fn(),
        computeMnxScoreLayout: vi.fn(),
        computeLayout: vi.fn(),
        computeFullScoreLayout: vi.fn(),
        relayoutRetainedScore: vi.fn(),
        applyPatchAndLayout: vi.fn(),
        fullLayout: vi.fn(),
        invalidateCache: vi.fn(),
        setEmitLayoutDebug: vi.fn(),
        dispose: vi.fn(),
      };
      const previous = displayList("previous", 80);
      const displayListRef = { current: previous as DisplayList | null };
      const args = {
        scoreDefinitions: ["Score", "Bass", "Piano"],
        wasmReady: true,
        mnxJson: "{}",
        viewMode: "horizon" as const,
        selectedPartIds: undefined,
        expandedCondensingStaves: undefined,
        computeDisplayList,
        backendRef: { current: backend },
        docScoreRef: { current: null },
        publishedScore: null,
        pageSetupRef: { current: DEFAULT_PART_PAGE_SETUP },
        cachedScoreInfoRef: { current: SCORE_INFO },
        displayListRef,
        displayListVersion: 1,
        displayListVersionRef: { current: 1 },
        spatialIndexRef: { current: null },
        paintNowRef: { current: vi.fn() },
        lastRelayoutKeyRef: { current: "" },
        lastRelayoutJsonRef: { current: "" },
        pendingRelayoutControllerRef: { current: null },
        setContentSize: vi.fn(),
        setDisplayListVersion: vi.fn(),
      };
      const hook = renderHook(({ selectedScoreIndex }) => useScoreViewRelayout({ ...args, selectedScoreIndex }), {
        initialProps: { selectedScoreIndex: 0 },
      });
      await waitFor(() => expect(computeDisplayList).toHaveBeenCalledOnce());
      const firstController = args.pendingRelayoutControllerRef.current;
      expect(firstController).not.toBeNull();
      const firstTask = useBackgroundTaskStore.getState().tasks[0]!.id;
      hook.rerender({ selectedScoreIndex: 1 });
      expect(firstController?.signal.aborted).toBe(true);
      hook.rerender({ selectedScoreIndex: 2 });
      expect(useBackgroundTaskStore.getState().tasks).toHaveLength(1);
      expect(useBackgroundTaskStore.getState().tasks[0]!.id).not.toBe(firstTask);
      first.resolve(displayList("obsolete", 120));
      await waitFor(() => expect(computeDisplayList).toHaveBeenCalledTimes(2));
      expect(computeDisplayList.mock.calls.map((call) => call[2])).toEqual([0, 2]);
      expect(displayListRef.current).toBe(previous);
      const latest = displayList("latest", 240);
      last.resolve(latest);
      await waitFor(() => expect(displayListRef.current).toBe(latest));
      await waitFor(() => expect(callbacks.length).toBeGreaterThan(0));
      while (callbacks.length) runNextFrame(callbacks);
      await waitFor(() => expect(useBackgroundTaskStore.getState().tasks).toEqual([]));
    });

    it("switches using all unpublished notes even when the worker retains an earlier edit", async () => {
      const callbacks = installAnimationFrameQueue();
      const publishedScore = scoreWithPart("bass");
      const workingScore = scoreWithPart("bass");
      workingScore.parts[0]!.measures[0]!.sequences[0]!.content = Array.from({ length: 8 }, (_, index) => ({
        type: "event",
        id: `note-${index}`,
        duration: { base: "eighth" },
        notes: [{ pitch: { step: "C", octave: 2 } }],
      }));
      const fullJson = JSON.stringify(serializeMnx(workingScore));
      const next = displayList("latest-note", 240);
      const layout = deferred<DisplayList>();
      const computeDisplayList = vi.fn().mockReturnValue(layout.promise);
      const backend: LayoutBackend = {
        isWorker: true,
        isReady: () => true,
        hasRetainedScore: () => true,
        cacheStats: () => [0, 0],
        layoutMetrics: () => ({ ...EMPTY_LAYOUT_METRICS }),
        getScoreInfo: vi.fn(),
        computeMnxScoreLayout: vi.fn(),
        computeLayout: vi.fn(),
        computeFullScoreLayout: vi.fn(),
        relayoutRetainedScore: vi.fn().mockResolvedValue(displayList("before-edit", 80)),
        applyPatchAndLayout: vi.fn(),
        fullLayout: vi.fn(),
        invalidateCache: vi.fn(),
        setEmitLayoutDebug: vi.fn(),
        dispose: vi.fn(),
      };
      const displayListRef = { current: displayList("before-edit", 80) as DisplayList | null };
      const args = {
        selectedScoreIndex: 1,
        scoreDefinitions: ["Score", "Bass"],
        wasmReady: true,
        viewMode: "horizon" as const,
        selectedPartIds: undefined,
        expandedCondensingStaves: undefined,
        computeDisplayList,
        backendRef: { current: backend },
        docScoreRef: { current: workingScore },
        pageSetupRef: { current: DEFAULT_PART_PAGE_SETUP },
        cachedScoreInfoRef: { current: SCORE_INFO },
        displayListRef,
        displayListVersion: 1,
        displayListVersionRef: { current: 1 },
        spatialIndexRef: { current: null },
        paintNowRef: { current: vi.fn() },
        lastRelayoutKeyRef: { current: "" },
        lastRelayoutJsonRef: { current: "" },
        pendingRelayoutControllerRef: { current: null },
        setContentSize: vi.fn(),
        setDisplayListVersion: vi.fn(),
      };
      const hook = renderHook(
        ({ publishedScore, mnxJson }) => useScoreViewRelayout({ ...args, publishedScore, mnxJson }),
        { initialProps: { publishedScore, mnxJson: JSON.stringify(serializeMnx(publishedScore)) } },
      );
      await waitFor(() => expect(computeDisplayList).toHaveBeenCalledWith(fullJson, SCORE_INFO, 1));
      expect(backend.relayoutRetainedScore).not.toHaveBeenCalled();
      expect(displayListRef.current?.elementBboxes?.[0]?.elementId).toBe("before-edit");

      // The trailing edit publishes while the new view's layout is still pending.
      hook.rerender({ publishedScore: workingScore, mnxJson: fullJson });
      layout.resolve(next);
      await waitFor(() => expect(displayListRef.current).toBe(next));
      expect(computeDisplayList).toHaveBeenCalledOnce();
      await waitFor(() => expect(callbacks.length).toBeGreaterThan(0));
      while (callbacks.length) runNextFrame(callbacks);
      await waitFor(() => expect(useBackgroundTaskStore.getState().tasks).toEqual([]));
    });

    it("recomputes the requested view without a retained backend score", async () => {
      const callbacks = installAnimationFrameQueue();
      const backend: LayoutBackend = {
        isWorker: true,
        isReady: () => true,
        hasRetainedScore: () => false,
        cacheStats: () => [0, 0],
        layoutMetrics: () => ({ ...EMPTY_LAYOUT_METRICS }),
        getScoreInfo: vi.fn(),
        computeMnxScoreLayout: vi.fn(),
        computeLayout: vi.fn(),
        computeFullScoreLayout: vi.fn(),
        relayoutRetainedScore: vi.fn(),
        applyPatchAndLayout: vi.fn(),
        fullLayout: vi.fn(),
        invalidateCache: vi.fn(),
        setEmitLayoutDebug: vi.fn(),
        dispose: vi.fn(),
      };
      const next = displayList("horizon", 240);
      const computeDisplayList = vi.fn().mockResolvedValue(next);
      const displayListRef = { current: displayList("paged", 80) as DisplayList | null };
      renderHook(() =>
        useScoreViewRelayout({
          selectedScoreIndex: 0,
          scoreDefinitions: ["Score"],
          wasmReady: true,
          mnxJson: "{}",
          viewMode: "horizon",
          selectedPartIds: undefined,
          expandedCondensingStaves: undefined,
          computeDisplayList,
          backendRef: { current: backend },
          docScoreRef: { current: null },
          publishedScore: null,
          pageSetupRef: { current: DEFAULT_PART_PAGE_SETUP },
          cachedScoreInfoRef: { current: SCORE_INFO },
          displayListRef,
          displayListVersion: 1,
          displayListVersionRef: { current: 1 },
          spatialIndexRef: { current: null },
          paintNowRef: { current: vi.fn() },
          lastRelayoutKeyRef: { current: "0|paged|Score|||" },
          lastRelayoutJsonRef: { current: "{}" },
          pendingRelayoutControllerRef: { current: null },
          setContentSize: vi.fn(),
          setDisplayListVersion: vi.fn(),
        }),
      );
      await waitFor(() => expect(displayListRef.current).toBe(next));
      expect(computeDisplayList).toHaveBeenCalledWith("{}", SCORE_INFO, 0);
      expect(backend.relayoutRetainedScore).not.toHaveBeenCalled();
      expect(useBackgroundTaskStore.getState().tasks).toMatchObject([{ blocking: true }]);
      await waitFor(() => expect(callbacks.length).toBeGreaterThan(0));
      while (callbacks.length) runNextFrame(callbacks);
      await waitFor(() => expect(useBackgroundTaskStore.getState().tasks).toEqual([]));
    });
  });

  it("does not install an index rebuilt for a superseded display list", async () => {
    const callbacks = installAnimationFrameQueue();
    const olderDisplayList = displayList("older", 80);
    const newerDisplayList = displayList("newer", 240);
    const displayListRef = { current: null as DisplayList | null };
    const spatialIndexRef = { current: null as SpatialIndex | null };
    const paintNow = vi.fn();

    await runSecondaryRelayout({
      mnxJson: "{}",
      selectedScoreIndex: 0,
      viewMode: "page",
      computeDisplayList: vi.fn(),
      getScoreInfo: vi.fn(),
      cachedScoreInfoRef: { current: SCORE_INFO },
      displayListRef,
      displayListVersionRef: { current: 0 },
      spatialIndexRef,
      docScoreRef: { current: null },
      paintNowRef: { current: paintNow },
      setDisplayListVersion: vi.fn(),
      precomputedDisplayList: olderDisplayList,
    });

    const newerSpatialIndex = SpatialIndex.fromDisplayList(newerDisplayList);
    displayListRef.current = newerDisplayList;
    spatialIndexRef.current = newerSpatialIndex;
    runNextFrame(callbacks);

    expect(spatialIndexRef.current).toBe(newerSpatialIndex);
    expect(paintNow).not.toHaveBeenCalled();
  });
});
