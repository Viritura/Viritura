// @vitest-environment happy-dom
import { act, renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useViewport } from "./useViewport";

const { reclamp } = vi.hoisted(() => ({
  reclamp: vi.fn<(args: { hasUserPositionedViewportRef: { current: boolean } }) => void>(),
}));
vi.mock("./useViewportEffects", () => ({
  useViewportReclamp: reclamp,
  useViewportWheel: vi.fn(),
  useViewportPinch: vi.fn(),
  useViewportMouseDrag: vi.fn(),
}));

beforeEach(() => reclamp.mockClear());

describe("programmatic viewport navigation", () => {
  it("locks responsive zoom for programmatic changes and reset, without locking scrolling", () => {
    const { result, rerender } = renderHook(
      ({ lockedZoom }: { lockedZoom: number | undefined }) =>
        useViewport({ contentWidth: 10000, contentHeight: 3000, initialZoom: 2, lockedZoom }),
      { initialProps: { lockedZoom: undefined as number | undefined } },
    );
    const container = document.createElement("div");
    Object.defineProperties(container, { clientWidth: { value: 800 }, clientHeight: { value: 600 } });
    result.current.containerRef.current = container;
    rerender({ lockedZoom: 0.315 });
    expect(result.current.viewport.zoom).toBe(0.315);
    act(() => {
      result.current.setZoom(4);
      result.current.setScroll(100, 200);
    });
    expect(result.current.viewport).toEqual({ zoom: 0.315, scrollX: 100, scrollY: 200 });
    act(() => result.current.resetViewport());
    expect(result.current.viewport.zoom).toBe(0.315);
    rerender({ lockedZoom: undefined });
    act(() => result.current.setZoom(1));
    expect(result.current.viewport.zoom).toBe(1);
  });

  it("retains an explicit scroll position across later layout changes until reset", () => {
    const { result } = renderHook(() => useViewport({ contentWidth: 2000, contentHeight: 3000, initialZoom: 1 }));
    const container = document.createElement("div");
    Object.defineProperties(container, { clientWidth: { value: 800 }, clientHeight: { value: 600 } });
    result.current.containerRef.current = container;
    const positioned = () => reclamp.mock.calls.at(-1)?.[0].hasUserPositionedViewportRef.current;
    expect(positioned()).toBe(false);
    act(() => result.current.setScroll(100, 200));
    expect(positioned()).toBe(true);
    expect(result.current.viewport.scrollX).toBe(100);
    expect(result.current.viewport.scrollY).toBe(200);
    act(() => result.current.resetViewport());
    expect(positioned()).toBe(false);
  });
});
