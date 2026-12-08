import { cleanup, fireEvent, render } from "@testing-library/react";
import { createRef } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ScoreCanvasHandle } from "../components/ScoreCanvas";
import { ClickScoreInteractions, type ReaderScreen } from "./ClickScoreInteractions";

let viewport: HTMLDivElement;
let setScroll: ReturnType<typeof vi.fn>;
const canvasRef = createRef<Pick<
  ScoreCanvasHandle,
  "getViewportElement" | "getViewport" | "setScroll" | "getCurrentPageIndex"
> | null>();

// Three single-page screens laid out 1000px apart.
const readerScreen = vi.fn((page: number, direction: number): ReaderScreen | null => {
  const target = page + direction;
  return target < 0 || target > 2 ? null : { page: target, x: target * 1000, y: 0 };
});

function mountReaderCanvas(): HTMLCanvasElement {
  Object.defineProperties(viewport, {
    clientWidth: { value: 800 },
    getBoundingClientRect: { value: () => new DOMRect(0, 0, 800, 600) },
  });
  const canvas = document.createElement("canvas");
  viewport.append(canvas);
  return canvas;
}

function lastScroll(): unknown {
  return setScroll.mock.calls.at(-1);
}

beforeEach(() => {
  viewport = document.createElement("div");
  document.body.append(viewport);
  setScroll = vi.fn();
  readerScreen.mockClear();
  const captured = new Set<number>();
  viewport.setPointerCapture = vi.fn((id: number) => captured.add(id));
  viewport.hasPointerCapture = vi.fn((id: number) => captured.has(id));
  viewport.releasePointerCapture = vi.fn((id: number) => captured.delete(id));
  canvasRef.current = {
    getViewportElement: () => viewport,
    getViewport: () => ({ scrollX: 100, scrollY: 20, zoom: 2 }),
    getCurrentPageIndex: () => 0,
    setScroll,
  };
});

afterEach(() => {
  cleanup();
  viewport.remove();
  canvasRef.current = null;
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("click score interactions", () => {
  it("scrolls live with a swipe, then turns reader screens with swipes and edge taps", () => {
    vi.stubGlobal("matchMedia", () => ({ matches: true }));
    const onClick = vi.fn();
    const canvas = mountReaderCanvas();
    canvas.addEventListener("click", onClick);
    render(<ClickScoreInteractions canvasRef={canvasRef} enabled readerScreen={readerScreen} />);
    fireEvent.pointerDown(canvas, { pointerId: 1, isPrimary: true, button: 0, clientX: 400, clientY: 200 });
    fireEvent.pointerMove(canvas, { pointerId: 1, clientX: 250, clientY: 260 });
    // The neighbouring screen scrolls into view horizontally; the reader frame never drifts vertically.
    expect(lastScroll()).toEqual([175, 20]);
    fireEvent.pointerUp(canvas, { pointerId: 1, clientX: 250, clientY: 200 });
    expect(readerScreen).toHaveBeenLastCalledWith(0, 1);
    expect(lastScroll()).toEqual([1000, 0]);
    fireEvent.click(canvas, { clientX: 250 });
    expect(onClick).not.toHaveBeenCalled();
    fireEvent.click(canvas, { clientX: 30 });
    expect(readerScreen).toHaveBeenLastCalledWith(0, -1);
    fireEvent.click(canvas, { clientX: 770 });
    expect(lastScroll()).toEqual([1000, 0]);
    fireEvent.click(canvas, { clientX: 400 });
    expect(onClick).toHaveBeenCalledOnce();
  });

  it("keeps vertical gestures on the current reader screen", () => {
    const canvas = mountReaderCanvas();
    render(<ClickScoreInteractions canvasRef={canvasRef} enabled readerScreen={readerScreen} />);
    fireEvent.pointerDown(canvas, { pointerId: 1, isPrimary: true, button: 0, clientX: 400, clientY: 200 });
    fireEvent.pointerMove(canvas, { pointerId: 1, clientX: 415, clientY: 120 });
    expect(lastScroll()).toEqual([100, 60]);
    fireEvent.pointerUp(canvas, { pointerId: 1, clientX: 415, clientY: 120 });
    expect(readerScreen).not.toHaveBeenCalled();
    expect(lastScroll()).toEqual([100, 60]);
  });

  it("animates turns and springs back when a drag does not turn the screen", () => {
    vi.useFakeTimers({ toFake: ["requestAnimationFrame", "cancelAnimationFrame", "performance"] });
    const canvas = mountReaderCanvas();
    render(<ClickScoreInteractions canvasRef={canvasRef} enabled readerScreen={readerScreen} />);
    fireEvent.pointerDown(canvas, { pointerId: 1, isPrimary: true, button: 0, clientX: 400, clientY: 200 });
    fireEvent.pointerMove(canvas, { pointerId: 1, clientX: 450, clientY: 200 });
    fireEvent.pointerUp(canvas, { pointerId: 1, clientX: 450, clientY: 200 });
    fireEvent.click(canvas, { clientX: 450 });
    expect(readerScreen).toHaveBeenLastCalledWith(0, 0);
    expect(lastScroll()).toEqual([75, 20]);
    vi.advanceTimersByTime(100);
    const [midX] = lastScroll() as [number, number];
    expect(midX).toBeGreaterThan(0);
    expect(midX).toBeLessThan(75);
    vi.advanceTimersByTime(300);
    expect(lastScroll()).toEqual([0, 0]);

    fireEvent.click(canvas, { clientX: 770 });
    vi.advanceTimersByTime(100);
    const [turningX] = lastScroll() as [number, number];
    expect(turningX).toBeGreaterThan(100);
    expect(turningX).toBeLessThan(1000);
    vi.advanceTimersByTime(300);
    expect(lastScroll()).toEqual([1000, 0]);
  });
  it("pans both axes and releases pointer capture after a drag", () => {
    render(<ClickScoreInteractions canvasRef={canvasRef} enabled />);
    fireEvent.pointerDown(viewport, { pointerId: 1, isPrimary: true, button: 0, clientX: 300, clientY: 200 });
    fireEvent.pointerMove(viewport, { pointerId: 1, clientX: 200, clientY: 160 });
    expect(setScroll).toHaveBeenCalledWith(150, 40);
    fireEvent.pointerUp(viewport, { pointerId: 1, clientX: 200, clientY: 160 });
    expect(viewport.releasePointerCapture).toHaveBeenCalledWith(1);
  });

  it("ignores cancelled gestures and disables dragging during playback", () => {
    const rendered = render(<ClickScoreInteractions canvasRef={canvasRef} enabled />);
    fireEvent.pointerDown(viewport, { pointerId: 2, isPrimary: true, button: 0, clientX: 250, clientY: 180 });
    fireEvent.pointerCancel(viewport, { pointerId: 2 });
    fireEvent.pointerUp(viewport, { pointerId: 2, clientX: 250, clientY: 180 });

    rendered.rerender(<ClickScoreInteractions canvasRef={canvasRef} enabled={false} />);
    fireEvent.pointerDown(viewport, { pointerId: 3, isPrimary: true, button: 0, clientX: 250, clientY: 180 });
    fireEvent.pointerMove(viewport, { pointerId: 3, clientX: 200, clientY: 160 });
    fireEvent.pointerUp(viewport, { pointerId: 3, clientX: 200, clientY: 160 });
    expect(setScroll).not.toHaveBeenCalled();
    expect(viewport.style.touchAction).toBe("");
  });

  it("suppresses clicks after a drag but allows a normal tap", () => {
    const canvas = document.createElement("canvas");
    viewport.append(canvas);
    const onClick = vi.fn();
    canvas.addEventListener("click", onClick);
    render(<ClickScoreInteractions canvasRef={canvasRef} enabled />);
    fireEvent.pointerDown(canvas, { pointerId: 1, isPrimary: true, button: 0, clientX: 300, clientY: 200 });
    fireEvent.pointerMove(canvas, { pointerId: 1, clientX: 200, clientY: 160 });
    fireEvent.pointerUp(canvas, { pointerId: 1, clientX: 200, clientY: 160 });
    fireEvent.click(canvas);
    expect(onClick).not.toHaveBeenCalled();
    fireEvent.pointerDown(canvas, { pointerId: 2, isPrimary: true, button: 0, clientX: 200, clientY: 160 });
    fireEvent.pointerUp(canvas, { pointerId: 2, clientX: 200, clientY: 160 });
    fireEvent.click(canvas);
    expect(onClick).toHaveBeenCalledOnce();
  });

  it("stops one-finger panning when a second touch starts a pinch", () => {
    render(<ClickScoreInteractions canvasRef={canvasRef} enabled />);
    fireEvent.pointerDown(viewport, {
      pointerId: 1,
      pointerType: "touch",
      isPrimary: true,
      button: 0,
      clientX: 300,
      clientY: 200,
    });
    fireEvent.pointerDown(viewport, { pointerId: 2, pointerType: "touch", isPrimary: false, button: 0 });
    fireEvent.pointerMove(viewport, { pointerId: 1, clientX: 200, clientY: 160 });
    expect(setScroll).not.toHaveBeenCalled();
  });
});
