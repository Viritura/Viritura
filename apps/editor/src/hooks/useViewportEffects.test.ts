// @vitest-environment happy-dom
import { createRef, useState } from "react";
import { act, fireEvent, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { clampScroll, type ViewportState } from "../viewport";
import { useViewport } from "./useViewport";
import { useViewportWheel, useViewportPinch } from "./useViewportEffects";
import { useSyncedWheel, useSyncedPinch } from "./useSyncedViewportEffects";
import { clampReaderScreenScrollY, computeReaderScreenFrames } from "../components/ScoreCanvas/viewportGeometry";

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

afterEach(() => vi.unstubAllGlobals());

describe("viewport gesture policies", () => {
  it("locks fitting reader screens and bounds overflow across wheel, drag, navigation, and resize", () => {
    let notifyResize: (() => void) | undefined;
    vi.stubGlobal(
      "ResizeObserver",
      class {
        constructor(callback: ResizeObserverCallback) {
          notifyResize = () => callback([], this);
        }
        observe() {}
        disconnect() {}
      },
    );
    let height = 600;
    const element = document.createElement("div");
    const canvas = document.createElement("canvas");
    element.append(canvas);
    Object.defineProperties(element, {
      clientWidth: { value: 800 },
      clientHeight: { get: () => height },
    });
    const frames = computeReaderScreenFrames(
      {
        commands: [],
        width: 800,
        height: 1800,
        pages: Array.from({ length: 3 }, (_, index) => ({
          pageNumber: index,
          systemIndices: [],
          yOffset: index * 600,
          height: 600,
        })),
        readerVerticalPan: true,
        readerOverflowSpPx: 1,
        pageOverflows: [{ pageNumber: 1, topOverflowSp: 0, bottomOverflowSp: 40 }],
      },
      "reader-page",
    );
    const constrainScrollY = (y: number, x: number, width: number, height: number, zoom: number) =>
      clampReaderScreenScrollY(frames, { x, y, zoom }, { width, height }, { left: 0, right: 0, top: 0, bottom: 0 });
    const { result } = renderHook(() => {
      const viewport = useViewport({
        contentWidth: 2640,
        contentHeight: 640,
        initialZoom: 1,
        constrainScrollY,
        scrollAnchor: "start",
      });
      viewport.containerRef.current = element;
      return viewport;
    });

    act(() => result.current.setScroll(0, 100));
    act(() => element.dispatchEvent(wheelEvent({ deltaY: 100, cancelable: true })));
    fireEvent.mouseDown(canvas, { button: 0, clientX: 400, clientY: 200 });
    fireEvent.mouseMove(window, { buttons: 1, clientX: 400, clientY: 100 });
    fireEvent.mouseUp(window);
    expect(result.current.viewport.scrollY).toBe(0);

    act(() => result.current.setScroll(920, 1000));
    expect(result.current.viewport.scrollY).toBe(40);
    act(() => element.dispatchEvent(wheelEvent({ deltaY: -100, cancelable: true })));
    expect(result.current.viewport.scrollY).toBe(0);
    fireEvent.mouseDown(canvas, { button: 0, clientX: 400, clientY: 200 });
    fireEvent.mouseMove(window, { buttons: 1, clientX: 400, clientY: 170 });
    fireEvent.mouseUp(window);
    expect(result.current.viewport.scrollY).toBe(30);

    act(() => result.current.setScroll(1840, 30));
    expect(result.current.viewport.scrollY).toBe(0);
    act(() => result.current.setScroll(920, 30));
    height = 700;
    act(() => notifyResize!());
    expect(result.current.viewport.scrollY).toBe(-30);
  });

  it("locks horizontal scrolling to the reading area across gestures, relayout, and resize", () => {
    let notifyResize: (() => void) | undefined;
    class TestResizeObserver {
      constructor(callback: ResizeObserverCallback) {
        notifyResize = () => callback([], this);
      }
      observe() {}
      unobserve() {}
      disconnect() {}
    }
    vi.stubGlobal("ResizeObserver", TestResizeObserver);
    let width = 800;
    const element = document.createElement("div");
    const canvas = document.createElement("canvas");
    element.append(canvas);
    Object.defineProperties(element, {
      clientWidth: { get: () => width },
      clientHeight: { value: 600 },
    });
    const { result, rerender, unmount } = renderHook(
      ({ locked, contentWidth, left }: { locked: boolean; contentWidth: number; left: number }) => {
        const viewport = useViewport({
          contentWidth,
          contentHeight: 3000,
          initialZoom: 1,
          safeArea: { left: 20, right: 200 },
          lockedScrollX: locked ? { left, right: 20 } : undefined,
        });
        viewport.containerRef.current = element;
        return viewport;
      },
      { initialProps: { locked: false, contentWidth: 600, left: 100 } },
    );

    act(() => result.current.setScroll(-70, 200));
    expect(result.current.viewport.scrollX).toBe(-70);
    rerender({ locked: true, contentWidth: 600, left: 100 });
    expect(result.current.viewport.scrollX).toBe(-140);

    act(() => element.dispatchEvent(wheelEvent({ deltaX: 120, deltaY: 60, cancelable: true })));
    expect(result.current.viewport).toEqual({ zoom: 1, scrollX: -140, scrollY: 260 });
    act(() => element.dispatchEvent(wheelEvent({ shiftKey: true, deltaY: 90, cancelable: true })));
    expect(result.current.viewport).toEqual({ zoom: 1, scrollX: -140, scrollY: 260 });

    fireEvent.mouseDown(canvas, { button: 0, clientX: 300, clientY: 200 });
    fireEvent.mouseMove(window, { buttons: 1, clientX: 200, clientY: 160 });
    fireEvent.mouseUp(window);
    expect(result.current.viewport).toEqual({ zoom: 1, scrollX: -140, scrollY: 300 });
    act(() => result.current.setScroll(999, 400));
    expect(result.current.viewport).toEqual({ zoom: 1, scrollX: -140, scrollY: 400 });
    act(() => result.current.setZoom(2));
    expect(result.current.viewport.scrollX).toBe(80);
    act(() => result.current.setZoom(1));
    expect(result.current.viewport.scrollX).toBe(-140);

    rerender({ locked: true, contentWidth: 1600, left: 100 });
    expect(result.current.viewport.scrollX).toBe(360);
    width = 1000;
    act(() => notifyResize!());
    expect(result.current.viewport.scrollX).toBe(260);
    rerender({ locked: true, contentWidth: 1600, left: 200 });
    expect(result.current.viewport.scrollX).toBe(210);

    rerender({ locked: false, contentWidth: 1600, left: 200 });
    act(() => element.dispatchEvent(wheelEvent({ deltaX: 40, cancelable: true })));
    expect(result.current.viewport.scrollX).toBe(250);
    unmount();
  });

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
