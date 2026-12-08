import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { DEFAULT_PAGE_SETUP } from "@viritura/core";
import type { DisplayList } from "@viritura/renderer";
import { useReaderPageSetup } from "./readerPageSetup";

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it("reflows for actual reading-surface resizes, including entering chrome-free playback", () => {
  vi.useFakeTimers();
  let notifyResize = () => {};
  vi.stubGlobal(
    "ResizeObserver",
    class {
      constructor(callback: () => void) {
        notifyResize = callback;
      }
      observe() {
        notifyResize();
      }
      disconnect() {}
    },
  );
  const container = document.createElement("div");
  const containerRef = { current: container };
  let width = 900;
  let height = 600;
  Object.defineProperties(container, {
    clientWidth: { get: () => width },
    clientHeight: { get: () => height },
  });
  const { result, rerender } = renderHook(() =>
    useReaderPageSetup({
      readerView: { responsive: true },
      pageSetupOverride: DEFAULT_PAGE_SETUP,
      score: null,
      scoreIndex: 0,
      viewMode: "page",
      containerRef,
      zoom: 1,
      safeArea: { left: 12, top: 12, right: 12, bottom: 12 },
      displayList: null,
      documentGeneration: 1,
    }),
  );
  const initial = result.current;
  rerender();
  expect(result.current).toBe(initial);
  act(() => {
    height += 48;
    notifyResize();
    vi.advanceTimersByTime(150);
  });
  expect(result.current?.height).toBeGreaterThan(initial?.height ?? 0);
  expect(result.current?.width).toBe(initial?.width);
  const fullBleed = result.current;
  act(() => {
    width = 600;
    height = 900;
    notifyResize();
    vi.advanceTimersByTime(150);
  });
  expect(result.current?.width).toBeLessThan(fullBleed?.width ?? 0);
  expect(result.current?.height).toBeGreaterThan(fullBleed?.height ?? 0);
});

it("auto-fits the default staff size from measured overflow and keeps the fitted size stable", () => {
  vi.useFakeTimers();
  let notifyResize = () => {};
  vi.stubGlobal(
    "ResizeObserver",
    class {
      constructor(callback: () => void) {
        notifyResize = callback;
      }
      observe() {
        notifyResize();
      }
      disconnect() {}
    },
  );
  const container = document.createElement("div");
  Object.defineProperties(container, {
    clientWidth: { value: 900 },
    clientHeight: { value: 600 },
  });
  let displayList: DisplayList | null = null;
  let documentGeneration = 1;
  const args = {
    readerView: { responsive: true },
    pageSetupOverride: DEFAULT_PAGE_SETUP,
    score: null,
    scoreIndex: 0,
    viewMode: "reader-page" as const,
    containerRef: { current: container },
    zoom: 1,
    safeArea: undefined,
  };
  const { result, rerender } = renderHook(() => useReaderPageSetup({ ...args, displayList, documentGeneration }));
  const initial = result.current!;
  expect(initial.readerVerticalPan).toBe(true);
  displayList = {
    commands: [],
    width: 900,
    height: 600,
    pages: [{ pageNumber: 1, systemIndices: [], yOffset: 0, height: initial.height * 3.78 }],
    readerAutoFit: initial.readerAutoFit,
    pageOverflows: [{ pageNumber: 0, topOverflowSp: 0, bottomOverflowSp: 100 }],
  };
  rerender();

  const fitted = result.current!;
  expect(fitted.spatiumMm).toBeLessThan(initial.spatiumMm);
  expect(fitted.readerAutoFit?.staffSizeMm).toBe(fitted.spatiumMm * 4);

  displayList = { ...displayList, readerAutoFit: fitted.readerAutoFit, pageOverflows: [] };
  rerender();
  expect(result.current?.spatiumMm).toBe(fitted.spatiumMm);

  documentGeneration = 2;
  rerender();
  expect(result.current?.spatiumMm).toBe(initial.spatiumMm);
});

it("preserves an explicit staff-size override instead of auto-fitting it", () => {
  const { result } = renderHook(() =>
    useReaderPageSetup({
      readerView: { responsive: true, staffSizeMm: 5 },
      pageSetupOverride: DEFAULT_PAGE_SETUP,
      score: null,
      scoreIndex: 0,
      viewMode: "reader-page",
      containerRef: { current: document.createElement("div") },
      zoom: 1,
      safeArea: undefined,
      displayList: null,
      documentGeneration: 1,
    }),
  );
  expect(result.current?.readerVerticalPan).toBe(true);
  expect(result.current?.readerAutoFit).toBeUndefined();
});
