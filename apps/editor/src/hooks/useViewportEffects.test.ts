// @vitest-environment happy-dom
import { createRef, useState } from "react";
import { act, renderHook } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { clampScroll, type ViewportState } from "../viewport";
import { useViewportWheel, useViewportPinch } from "./useViewportEffects";
import { useSyncedWheel, useSyncedPinch } from "./useSyncedViewportEffects";

function container(left: number, top: number) {
  const ref = createRef<HTMLDivElement>();
  ref.current = document.createElement("div");
  Object.defineProperties(ref.current, {
    clientWidth: { value: 800 },
    clientHeight: { value: 600 },
    getBoundingClientRect: { value: () => new DOMRect(left, top, 800, 600) },
  });
  return ref;
}

const initial: ViewportState = { scrollX: 100, scrollY: 200, zoom: 1 };

function wheelEvent(options: WheelEventInit): WheelEvent {
  const event = new WheelEvent("wheel", options);
  // happy-dom's WheelEvent does not initialize inherited MouseEvent fields.
  Object.defineProperties(event, {
    ctrlKey: { value: options.ctrlKey ?? false },
    metaKey: { value: options.metaKey ?? false },
    shiftKey: { value: options.shiftKey ?? false },
    clientX: { value: options.clientX ?? 0 },
    clientY: { value: options.clientY ?? 0 },
  });
  return event;
}

describe("viewport gesture policies", () => {
  it("blocks wheel and pinch zoom for responsive reading but keeps wheel scrolling", () => {
    const containerRef = container(0, 0);
    const { result } = renderHook(() => {
      const [viewport, setViewport] = useState(initial);
      const deps = {
        containerRef,
        contentWidth: 2000,
        contentHeight: 3000,
        clampScrollX: clampScroll,
        clampScrollY: clampScroll,
        setViewport,
        hasUserPositionedViewportRef: { current: false },
        zoomEnabled: false,
      };
      useViewportWheel(deps);
      useViewportPinch(deps);
      return viewport;
    });
    act(() => {
      containerRef.current!.dispatchEvent(wheelEvent({ ctrlKey: true, deltaY: -100, cancelable: true }));
      for (const [type, separation] of [
        ["touchstart", 50],
        ["touchmove", 100],
      ] as const) {
        const event = new Event(type, { cancelable: true });
        Object.defineProperty(event, "touches", {
          value: { length: 2, item: (i: number) => ({ clientX: 200 + i * separation, clientY: 200 }) },
        });
        containerRef.current!.dispatchEvent(event);
        expect(event.defaultPrevented).toBe(true);
      }
    });
    expect(result.current).toEqual(initial);
    act(() => containerRef.current!.dispatchEvent(wheelEvent({ deltaY: 60, cancelable: true })));
    expect(result.current.zoom).toBe(initial.zoom);
    expect(result.current.scrollY).toBeGreaterThan(initial.scrollY);
  });

  it("keeps single-viewport axis clamps, trackpad scrolling and interaction notifications", () => {
    const containerRef = container(40, 60);
    const onUserInteract = vi.fn();
    const positioned = { current: false };
    const clampScrollX: typeof clampScroll = (scroll, content, size, zoom) =>
      clampScroll(scroll, content, size, zoom, { leading: 100 });
    const clampScrollY: typeof clampScroll = (scroll, content, size, zoom) =>
      clampScroll(scroll, content, size, zoom, { leading: 50 });
    const { result } = renderHook(() => {
      const [viewport, setViewport] = useState(initial);
      useViewportWheel({
        containerRef,
        contentWidth: 2000,
        contentHeight: 3000,
        clampScrollX,
        clampScrollY,
        setViewport,
        hasUserPositionedViewportRef: positioned,
        onUserInteract,
      });
      return viewport;
    });
    act(() =>
      containerRef.current!.dispatchEvent(
        wheelEvent({
          ctrlKey: true,
          clientX: 240,
          clientY: 360,
          deltaY: -100,
          cancelable: true,
        }),
      ),
    );
    expect(result.current.zoom).toBeCloseTo(1.1);
    expect((300 - result.current.scrollX) * 1.1).toBeCloseTo(200);
    expect((500 - result.current.scrollY) * 1.1).toBeCloseTo(300);
    act(() =>
      containerRef.current!.dispatchEvent(
        wheelEvent({
          deltaX: 10000,
          deltaY: 10000,
          cancelable: true,
        }),
      ),
    );
    expect(result.current.scrollX).toBeCloseTo(2000 - 100 / 1.1);
    expect(result.current.scrollY).toBeCloseTo(3000 - 50 / 1.1);
    expect(positioned.current).toBe(true);
    expect(onUserInteract).toHaveBeenCalledTimes(2);
  });

  it("zooms at the active synced container while clamping to shared dimensions", () => {
    const leftRef = container(0, 0);
    const rightRef = container(900, 50);
    const { result } = renderHook(() => {
      const [viewport, setViewport] = useState(initial);
      useSyncedWheel({
        leftRef,
        rightRef,
        contentWidth: 2000,
        contentHeight: 3000,
        getContainerSize: () => ({ clientWidth: 800, clientHeight: 600 }),
        setViewport,
      });
      return viewport;
    });
    act(() =>
      rightRef.current!.dispatchEvent(
        wheelEvent({
          ctrlKey: true,
          clientX: 1100,
          clientY: 350,
          deltaY: -100,
          cancelable: true,
        }),
      ),
    );
    expect(result.current.zoom).toBeCloseTo(1.1);
    expect((300 - result.current.scrollX) * 1.1).toBeCloseTo(200);
    expect((500 - result.current.scrollY) * 1.1).toBeCloseTo(300);
    const x = result.current.scrollX;
    act(() => rightRef.current!.dispatchEvent(wheelEvent({ deltaX: 40, deltaY: 0 })));
    expect(result.current.scrollX).toBe(x);
  });

  it("anchors a synced pinch at the two-touch midpoint relative to the active container", () => {
    const leftRef = container(0, 0);
    const rightRef = container(900, 50);
    const { result } = renderHook(() => {
      const [viewport, setViewport] = useState(initial);
      useSyncedPinch({
        leftRef,
        rightRef,
        contentWidth: 2000,
        contentHeight: 3000,
        getContainerSize: () => ({ clientWidth: 800, clientHeight: 600 }),
        setViewport,
      });
      return viewport;
    });
    const touchEvent = (type: string, points: { clientX: number; clientY: number }[]) => {
      const event = new Event(type, { cancelable: true });
      Object.defineProperty(event, "touches", { value: { length: 2, item: (i: number) => points[i] } });
      return event;
    };
    act(() =>
      rightRef.current!.dispatchEvent(
        touchEvent("touchstart", [
          { clientX: 1050, clientY: 350 },
          { clientX: 1150, clientY: 350 },
        ]),
      ),
    );
    act(() =>
      rightRef.current!.dispatchEvent(
        touchEvent("touchmove", [
          { clientX: 1000, clientY: 350 },
          { clientX: 1200, clientY: 350 },
        ]),
      ),
    );
    expect(result.current.zoom).toBe(2);
    expect(result.current.scrollX).toBe(200);
    expect(result.current.scrollY).toBe(350);
  });
});
