import { clampScroll, zoomAtPoint, type ViewportState } from "../../viewport";

interface ZoomBounds {
  contentWidth: number;
  contentHeight: number;
  clientWidth: number;
  clientHeight: number;
  clampScrollX?: typeof clampScroll;
  clampScrollY?: typeof clampScroll;
}

export function zoomViewportAt(
  viewport: ViewportState,
  x: number,
  y: number,
  zoom: number,
  bounds: ZoomBounds,
): ViewportState {
  const next = zoomAtPoint(viewport, x, y, zoom);
  const {
    contentWidth,
    contentHeight,
    clientWidth,
    clientHeight,
    clampScrollX = clampScroll,
    clampScrollY = clampScroll,
  } = bounds;
  return {
    scrollX: clampScrollX(next.scrollX, contentWidth, clientWidth, next.zoom),
    scrollY: clampScrollY(next.scrollY, contentHeight, clientHeight, next.zoom),
    zoom: next.zoom,
  };
}

export function getTouchDistance(touches: TouchList): number {
  const t0 = touches.item(0)!;
  const t1 = touches.item(1)!;
  return Math.hypot(t0.clientX - t1.clientX, t0.clientY - t1.clientY);
}

export function getTouchCenter(touches: TouchList, rect: DOMRect): { x: number; y: number } {
  const t0 = touches.item(0)!;
  const t1 = touches.item(1)!;
  return {
    x: (t0.clientX + t1.clientX) / 2 - rect.left,
    y: (t0.clientY + t1.clientY) / 2 - rect.top,
  };
}
