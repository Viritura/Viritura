import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import { createRef, type ComponentProps } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { PlayheadOverlay, PlaybackState } from "@viritura/playback";
import type { DisplayList, ScoreInfo } from "@viritura/renderer";
import { ScoreCanvas, type ScoreCanvasHandle } from "../components/ScoreCanvas";
import type { LayoutBackend } from "../components/ScoreCanvas/layoutBackend";
import type { initWasmAndFont } from "../components/ScoreCanvas/initWasmAndFont";
import { contentSizeForMode, scoreViewRelayoutKey } from "../components/ScoreCanvas/initialLoad";
import { runSecondaryRelayout, useScoreViewRelayout } from "../components/ScoreCanvas/relayoutEffects";
import { useBackgroundTaskStore } from "../store/backgroundTaskStore";

const mocks = vi.hoisted(() => ({
  playback: {
    status: "playing" as PlaybackState["status"],
    playheadPosition: { measureIndex: 0, beat: 1 },
  },
  overlay: vi.fn<(props: ComponentProps<typeof PlayheadOverlay>) => void>(),
  computeDisplayList: vi.fn<() => Promise<DisplayList>>(),
  initialize: vi.fn<typeof initWasmAndFont>(),
  backend: null as LayoutBackend | null,
  viewportOptions: vi.fn<(options: Parameters<typeof import("../hooks/useViewport").useViewport>[0]) => void>(),
  setZoom: vi.fn(),
  setScroll: vi.fn(),
  resetViewport: vi.fn(),
  viewport: { zoom: 1, scrollX: 0, scrollY: 0 },
  selection: { kind: "none" },
  selectionActions: { clearSelection: vi.fn() },
  document: { mnxJson: '{"mnx":{"version":1},"parts":[]}', score: null, dirty: false },
  documentActions: { updateScore: vi.fn() },
  documentStore: {
    subscribe: vi.fn(() => vi.fn()),
    getState: () => ({ workingScore: null, score: null, mnxJson: mocks.document.mnxJson }),
  },
  playbackActions: {},
  follow: {
    detached: true,
    onUserInteract: vi.fn(),
    onPlayheadRect: vi.fn(),
    reengage: vi.fn(),
  },
}));

vi.mock("@viritura/playback", () => ({
  usePlaybackState: () => mocks.playback,
  usePlaybackActions: () => mocks.playbackActions,
  get latestPlaybackActions() {
    return mocks.playbackActions;
  },
  useFollowEnabled: () => true,
  PlayheadOverlay: (props: ComponentProps<typeof PlayheadOverlay>) => {
    mocks.overlay(props);
    return null;
  },
}));
vi.mock("../hooks/useViewport", async () => {
  const { useRef } = await import("react");
  return {
    useViewport: (options: Parameters<typeof import("../hooks/useViewport").useViewport>[0]) => {
      mocks.viewportOptions(options);
      return {
        viewport: mocks.viewport,
        containerRef: useRef<HTMLDivElement>(null),
        dragLockRef: useRef(false),
        isDragging: false,
        setZoom: mocks.setZoom,
        setScroll: mocks.setScroll,
        resetViewport: mocks.resetViewport,
      };
    },
  };
});
vi.mock("../hooks/useFollowPlayhead", () => ({ useFollowPlayhead: () => mocks.follow }));
vi.mock("../store/DocumentContext", () => ({
  useDocument: () => mocks.document,
  useDocumentActions: () => mocks.documentActions,
  useDocumentStoreApi: () => mocks.documentStore,
}));
vi.mock("../store/selectionStore", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../store/selectionStore")>()),
  useSelection: () => mocks.selection,
  useSelectionActions: () => mocks.selectionActions,
}));
vi.mock("../store/noteInputStore", () => ({
  useNoteInput: () => ({ state: { active: false } }),
}));
vi.mock("../components/InputCursor", () => ({ InputCursor: () => <div data-testid="input-cursor" /> }));
vi.mock("../components/ScoreCanvas/usePlayPauseShortcut", () => ({ usePlayPauseShortcut: vi.fn() }));
vi.mock("../components/ScoreCanvas/initWasmAndFont", () => ({
  initWasmAndFont: mocks.initialize,
}));
vi.mock("../components/ScoreCanvas/computeDisplayList", () => ({
  computeDisplayListImpl: mocks.computeDisplayList,
  prewarmPatchChain: vi.fn().mockResolvedValue(undefined),
}));
vi.mock("../components/ScoreCanvas/paintScoreFrame", () => ({ paintScoreFrame: vi.fn() }));
vi.mock("../components/ScoreCanvas/relayoutEffects", () => ({
  useFastLayoutCallback: vi.fn(),
  useScoreViewRelayout: vi.fn(),
  runSecondaryRelayout: vi.fn(),
}));

const SCORE_INFO: ScoreInfo = {
  partCount: 1,
  partNames: ["Piano"],
  measureCount: 12,
  layoutCount: 1,
  scoreCount: 1,
  scoreNames: ["Full score"],
};

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: Error) => void;
  const promise = new Promise<T>((resolvePromise, rejectPromise) => {
    resolve = resolvePromise;
    reject = rejectPromise;
  });
  return { promise, resolve, reject };
}

function displayList(pageCount: number): DisplayList {
  return {
    commands: [],
    width: 800,
    height: 1000 * pageCount,
    pages: Array.from({ length: pageCount }, (_, pageNumber) => ({
      pageNumber,
      yOffset: pageNumber * 1000,
      width: 800,
      height: 1000,
      systemIndices: [],
    })),
  };
}

function latestOverlay() {
  const props = mocks.overlay.mock.calls.at(-1)?.[0];
  expect(props).toBeDefined();
  return props!;
}

function expectUnchangedViewport() {
  expect(mocks.setZoom).not.toHaveBeenCalled();
  expect(mocks.setScroll).not.toHaveBeenCalled();
  expect(mocks.resetViewport).not.toHaveBeenCalled();
  expect(latestOverlay()).toMatchObject({ zoom: 1, scrollX: 0, scrollY: 0 });
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.playback.status = "playing";
  mocks.playback.playheadPosition = { measureIndex: 0, beat: 1 };
  mocks.document.mnxJson = '{"mnx":{"version":1},"parts":[]}';
  mocks.computeDisplayList.mockReset();
  const backend: LayoutBackend = {
    isReady: () => true,
    isWorker: true,
    hasRetainedScore: () => false,
    cacheStats: () => [0, 0],
    layoutMetrics: vi.fn(),
    getScoreInfo: vi.fn().mockResolvedValue(SCORE_INFO),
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
  mocks.backend = backend;
  mocks.initialize.mockImplementation(({ backendRef, setWasmReady }) => {
    backendRef.current = backend;
    setWasmReady(true);
    return () => {
      backendRef.current = null;
    };
  });
  // Keep animation/idle work out of the regression: no frame or viewport event
  // should be needed to publish a completed initial layout.
  vi.stubGlobal(
    "requestAnimationFrame",
    vi.fn(() => 1),
  );
  vi.stubGlobal("cancelAnimationFrame", vi.fn());
  vi.stubGlobal(
    "requestIdleCallback",
    vi.fn(() => 1),
  );
});

afterEach(() => {
  cleanup();
  useBackgroundTaskStore.setState(useBackgroundTaskStore.getInitialState());
  vi.unstubAllGlobals();
});

describe("ScoreCanvas playback lifecycle", () => {
  it("locks only vertical reader mode to the reflowed reading area's horizontal center", () => {
    mocks.computeDisplayList.mockResolvedValue(displayList(1));
    const readerView = { responsive: true };
    const safeArea = { left: 200, right: 100 };
    const layoutSafeArea = { left: 12, right: 12 };
    const mounted = render(
      <ScoreCanvas
        viewMode="reader-scroll"
        readerView={readerView}
        safeArea={safeArea}
        layoutSafeArea={layoutSafeArea}
      />,
    );
    expect(mocks.viewportOptions).toHaveBeenLastCalledWith(expect.objectContaining({ lockedScrollX: layoutSafeArea }));
    mounted.rerender(
      <ScoreCanvas viewMode="page" readerView={readerView} safeArea={safeArea} layoutSafeArea={layoutSafeArea} />,
    );
    expect(mocks.viewportOptions).toHaveBeenLastCalledWith(expect.objectContaining({ lockedScrollX: undefined }));
  });

  it("discards a superseded initial layout without clearing the newer load", async () => {
    const stale = deferred<DisplayList>();
    const current = deferred<DisplayList>();
    mocks.computeDisplayList.mockReturnValueOnce(stale.promise).mockReturnValueOnce(current.promise);
    const mounted = render(<ScoreCanvas viewMode="page" />);
    await waitFor(() => expect(mocks.computeDisplayList).toHaveBeenCalledTimes(1));
    mocks.document.mnxJson = '{"mnx":{"version":1},"parts":[],"global":{"measures":[]}}';
    mounted.rerender(<ScoreCanvas viewMode="page" />);
    await waitFor(() => expect(mocks.computeDisplayList).toHaveBeenCalledTimes(2));
    await act(async () => stale.resolve(displayList(2)));
    expect(screen.getByRole("status").textContent).toBe("Laying out score");
    expect(latestOverlay().displayList).toBeNull();
    const finalLayout = displayList(3);
    await act(async () => current.resolve(finalLayout));
    expect(screen.getByLabelText("Interactive music score").style.display).not.toBe("none");
    expect(latestOverlay().displayList).toBe(finalLayout);
  });

  it("publishes the new layout and latest playing position after returning to the canvas without zoom", async () => {
    const firstLayout = displayList(2);
    const returningLayout = displayList(4);
    const pendingLayout = deferred<DisplayList>();
    mocks.computeDisplayList.mockResolvedValueOnce(firstLayout).mockReturnValueOnce(pendingLayout.promise);
    const first = render(<ScoreCanvas viewMode="page" />);
    await waitFor(() => expect(latestOverlay().displayList).toBe(firstLayout));
    expect(latestOverlay().playheadPosition).toBe(mocks.playback.playheadPosition);
    first.unmount();

    mocks.playback.playheadPosition = { measureIndex: 6, beat: 2 };
    const returned = render(<ScoreCanvas viewMode="page" />);
    await waitFor(() => expect(mocks.computeDisplayList).toHaveBeenCalledTimes(2));
    expect(screen.getByRole("status").textContent).toBe("Laying out score");
    expect(latestOverlay().displayList).toBeNull();
    expect(latestOverlay().playheadPosition).toBeNull();

    mocks.playback.playheadPosition = { measureIndex: 7, beat: 3 };
    returned.rerender(<ScoreCanvas viewMode="page" />);
    expect(latestOverlay().playheadPosition).toBeNull();
    await act(async () => pendingLayout.resolve(returningLayout));

    expect(screen.getByLabelText("Interactive music score").style.display).not.toBe("none");
    expect(latestOverlay().displayList).toBe(returningLayout);
    expect(latestOverlay().playheadPosition).toBe(mocks.playback.playheadPosition);
    expectUnchangedViewport();
  });

  it.each(["paused", "stopped", "loading"] as const)(
    "passes null to the overlay and hides follow when %s retains a position",
    async (status) => {
      vi.mocked(requestAnimationFrame).mockImplementation((callback) =>
        window.setTimeout(() => callback(performance.now()), 0),
      );
      vi.mocked(cancelAnimationFrame).mockImplementation((frame) => window.clearTimeout(frame));
      const layout = displayList(2);
      mocks.computeDisplayList.mockResolvedValue(layout);
      const mounted = render(<ScoreCanvas viewMode="page" />);
      await waitFor(() => expect(latestOverlay().displayList).toBe(layout));
      expect(latestOverlay().playheadPosition).toBe(mocks.playback.playheadPosition);
      expect(await screen.findByRole("button", { name: /follow/i })).not.toBeNull();

      mocks.playback.status = status;
      mounted.rerender(<ScoreCanvas viewMode="page" />);

      expect(mocks.playback.playheadPosition).not.toBeNull();
      expect(latestOverlay().playheadPosition).toBeNull();
      expect(screen.queryByRole("button", { name: /follow/i })).toBeNull();
      expectUnchangedViewport();
    },
  );

  it("does not mistake the initial load for a layout-debug toggle", async () => {
    vi.mocked(mocks.backend!.getScoreInfo).mockResolvedValue({
      ...SCORE_INFO,
      scoreCount: 2,
      scoreNames: ["Full score", "Piano"],
    });
    const layout = displayList(2);
    mocks.computeDisplayList.mockResolvedValue(layout);
    render(<ScoreCanvas viewMode="page" />);
    await waitFor(() => expect(latestOverlay().displayList).toBe(layout));
    await act(async () => {});

    // A spurious debug flip invalidated the retained engine, repeated the
    // multi-second full layout, and made the patch-chain pre-warm bail.
    expect(runSecondaryRelayout).not.toHaveBeenCalled();
    expect(mocks.backend?.invalidateCache).not.toHaveBeenCalled();
  });

  it("reports loaded page counts on initial mount and remount without viewport events", async () => {
    const onPageCountChange = vi.fn();
    const onViewportChange = vi.fn();
    for (const pageCount of [3, 5]) {
      const pendingLayout = deferred<DisplayList>();
      mocks.computeDisplayList.mockReturnValueOnce(pendingLayout.promise);
      onPageCountChange.mockClear();
      const mounted = render(
        <ScoreCanvas viewMode="page" onPageCountChange={onPageCountChange} onViewportChange={onViewportChange} />,
      );
      await waitFor(() => expect(screen.getByText("Laying out score")).toBeTruthy());
      expect(onPageCountChange).toHaveBeenLastCalledWith(0);
      onViewportChange.mockClear();

      await act(async () => pendingLayout.resolve(displayList(pageCount)));

      expect(onPageCountChange).toHaveBeenLastCalledWith(pageCount);
      expect(onViewportChange).not.toHaveBeenCalled();
      expectUnchangedViewport();
      mounted.unmount();
    }
  });

  it("suppresses the retained position while WASM is not ready", () => {
    mocks.initialize.mockImplementation(() => () => undefined);
    render(<ScoreCanvas viewMode="page" />);
    expect(latestOverlay().playheadPosition).toBeNull();
    expect(mocks.computeDisplayList).not.toHaveBeenCalled();
  });

  it("uses only the click playhead overlay in click interaction mode", async () => {
    mocks.computeDisplayList.mockResolvedValue(displayList(2));
    render(<ScoreCanvas viewMode="page" interactionMode="click" />);
    await waitFor(() => expect(mocks.computeDisplayList).toHaveBeenCalled());

    expect(mocks.overlay.mock.calls.filter(([props]) => props.onPlayheadRect !== undefined)).toHaveLength(0);
    expect(mocks.overlay).toHaveBeenCalled();
    expect(latestOverlay().playheadPosition).toBeNull();
    expect(screen.queryByRole("button", { name: /follow/i })).toBeNull();
  });

  it("removes the editing cursor when switching from Write to Click", () => {
    const mounted = render(<ScoreCanvas interactionMode="write" />);
    expect(screen.getByTestId("input-cursor")).toBeTruthy();
    mounted.rerender(<ScoreCanvas interactionMode="click" />);
    expect(screen.queryByTestId("input-cursor")).toBeNull();
  });

  it.each([false, true])(
    "restores a distant viewport only after the destination layout unless superseded (superseded=%s)",
    async (superseded) => {
      mocks.computeDisplayList.mockResolvedValue(displayList(1));
      const ref = createRef<ScoreCanvasHandle>();
      const mounted = render(<ScoreCanvas ref={ref} viewMode="page" interactionMode="click" sourcePartIndex={0} />);
      await waitFor(() => expect(ref.current?.getDisplayList()).not.toBeNull());
      mounted.rerender(<ScoreCanvas ref={ref} viewMode="horizon" interactionMode="write" />);
      const saved = { zoom: 1, scrollX: 5000, scrollY: 0 };
      act(() => ref.current!.restoreViewport(saved));
      if (superseded) act(() => ref.current!.setScroll(100, 0));
      mocks.setScroll.mockClear();
      const args = vi.mocked(useScoreViewRelayout).mock.calls.at(-1)![0];
      const destination = { ...displayList(1), width: 10000 };
      act(() => {
        args.displayListRef.current = destination;
        args.onLayoutCommitted?.(scoreViewRelayoutKey(0, "horizon", []));
        args.setContentSize(contentSizeForMode(destination, "horizon"));
        args.setDisplayListVersion((version) => version + 1);
      });
      if (superseded) expect(mocks.setScroll).not.toHaveBeenCalledWith(5000, 0);
      else expect(mocks.setScroll).toHaveBeenCalledWith(5000, 0);
    },
  );

  it("fits after asynchronous layout finishes and reapplies an explicit Fit request", async () => {
    const pendingLayout = deferred<DisplayList>();
    mocks.computeDisplayList.mockReturnValue(pendingLayout.promise);
    const mounted = render(<ScoreCanvas viewMode="page" fitToView fitRequest={0} />);
    const viewport = screen.getByLabelText("Interactive music score").parentElement!.parentElement!;
    Object.defineProperties(viewport, {
      clientWidth: { configurable: true, value: 800 },
      clientHeight: { configurable: true, value: 600 },
    });
    await act(async () => pendingLayout.resolve(displayList(2)));
    expect(mocks.setZoom).toHaveBeenLastCalledWith(0.6);

    Object.defineProperty(viewport, "clientHeight", { value: 900 });
    mounted.rerender(<ScoreCanvas viewMode="page" fitToView fitRequest={1} />);
    expect(mocks.setZoom).toHaveBeenLastCalledWith(0.9);
  });

  it("suppresses the retained position when asynchronous initial layout fails", async () => {
    const pendingLayout = deferred<DisplayList>();
    mocks.computeDisplayList.mockReturnValue(pendingLayout.promise);
    render(<ScoreCanvas viewMode="page" />);
    await waitFor(() => expect(mocks.computeDisplayList).toHaveBeenCalled());
    await act(async () => pendingLayout.reject(new Error("Layout unavailable")));

    expect(screen.getByText("Error loading score: Layout unavailable")).toBeTruthy();
    expect(screen.queryByText("Laying out score")).toBeNull();
    expect(latestOverlay().playheadPosition).toBeNull();
  });
});
