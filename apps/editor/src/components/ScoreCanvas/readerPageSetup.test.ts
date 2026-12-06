import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { DEFAULT_PAGE_SETUP } from "@viritura/core";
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
