import { useEffect, type RefObject } from "react";
import type { ScoreCanvasHandle } from "../components/ScoreCanvas";

const DRAG_THRESHOLD = 6;
const TURN_MS = 260;

export interface ReaderScreen {
  readonly page: number;
  readonly x: number;
  readonly y: number;
}

interface ClickScoreInteractionsProps {
  readonly canvasRef: RefObject<Pick<
    ScoreCanvasHandle,
    "getViewportElement" | "getViewport" | "setScroll" | "getCurrentPageIndex"
  > | null>;
  readonly enabled: boolean;
  /**
   * Responsive screen turns: the centered scroll for the screen `direction` screens from `page`,
   * or null past either end. Neighbouring screens sit beside the current one, so drags scroll live.
   */
  readonly readerScreen?: ((page: number, direction: -1 | 0 | 1) => ReaderScreen | null) | undefined;
}

interface DragState {
  pointerId: number;
  x: number;
  y: number;
  left: number;
  top: number;
  zoom: number;
  page: number;
  moved: boolean;
  verticalPan: boolean;
}

function reducedMotion(): boolean {
  return window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
}

function easeOutCubic(t: number): number {
  return 1 - (1 - t) ** 3;
}

export function ClickScoreInteractions({ canvasRef, enabled, readerScreen }: ClickScoreInteractionsProps) {
  useEffect(() => {
    const viewportElement = canvasRef.current?.getViewportElement();
    if (!viewportElement) return;
    const viewport: HTMLElement = viewportElement;
    const previousCursor = viewport.style.cursor;
    const previousTouchAction = viewport.style.touchAction;
    viewport.style.cursor = enabled ? "grab" : "default";
    viewport.style.touchAction = enabled ? "none" : previousTouchAction;
    let drag: DragState | undefined;
    let suppressClick = false;
    // Viewport state lags a render behind setScroll, so track the latest scroll and settled page here.
    let scroll: { x: number; y: number } | undefined;
    let settledPage: number | undefined;
    let frame: number | undefined;

    function scrollTo(x: number, y: number): void {
      scroll = { x, y };
      canvasRef.current?.setScroll(x, y);
    }

    function stopAnimation(): void {
      if (frame !== undefined) cancelAnimationFrame(frame);
      frame = undefined;
    }

    function animateTo(target: ReaderScreen): void {
      stopAnimation();
      settledPage = target.page;
      const current = canvasRef.current?.getViewport();
      const from = scroll ?? (current && { x: current.scrollX, y: current.scrollY });
      if (!from || reducedMotion()) {
        scrollTo(target.x, target.y);
        return;
      }
      const start = performance.now();
      const step = (now: number): void => {
        const t = Math.min(1, (now - start) / TURN_MS);
        const eased = easeOutCubic(t);
        scrollTo(from.x + (target.x - from.x) * eased, from.y + (target.y - from.y) * eased);
        frame = t < 1 ? requestAnimationFrame(step) : undefined;
        if (frame === undefined) scroll = undefined;
      };
      frame = requestAnimationFrame(step);
    }

    function currentPage(): number {
      return (frame !== undefined ? settledPage : undefined) ?? canvasRef.current?.getCurrentPageIndex() ?? 0;
    }

    function turn(page: number, direction: -1 | 1): boolean {
      const target = readerScreen?.(page, direction);
      if (!target) return false;
      animateTo(target);
      return true;
    }

    function settle(page: number): void {
      const target = readerScreen?.(page, 0);
      if (target) animateTo(target);
    }

    function finish(): void {
      const current = drag;
      drag = undefined;
      viewport.style.cursor = enabled ? "grab" : "default";
      if (current && viewport.hasPointerCapture(current.pointerId)) {
        viewport.releasePointerCapture(current.pointerId);
      }
    }

    function down(event: PointerEvent): void {
      if (event.pointerType === "touch" && !event.isPrimary && drag) {
        finish();
        suppressClick = true;
        return;
      }
      if (!enabled || !event.isPrimary || event.button !== 0 || drag) return;
      const current = canvasRef.current?.getViewport();
      if (!current) return;
      const animating = frame !== undefined;
      const page = currentPage();
      stopAnimation();
      suppressClick = false;
      const origin = animating && scroll ? scroll : { x: current.scrollX, y: current.scrollY };
      scroll = origin;
      drag = {
        pointerId: event.pointerId,
        x: event.clientX,
        y: event.clientY,
        left: origin.x,
        top: origin.y,
        zoom: current.zoom,
        page,
        moved: false,
        verticalPan: false,
      };
    }

    function move(event: PointerEvent): void {
      if (!drag || event.pointerId !== drag.pointerId) return;
      const dx = event.clientX - drag.x;
      const dy = event.clientY - drag.y;
      if (!drag.moved && Math.hypot(dx, dy) < DRAG_THRESHOLD) return;
      if (!drag.moved) viewport.setPointerCapture(event.pointerId);
      drag.moved = true;
      drag.verticalPan = !!readerScreen && Math.abs(dy) > Math.abs(dx);
      viewport.style.cursor = "grabbing";
      scrollTo(
        drag.left - (drag.verticalPan ? 0 : dx / drag.zoom),
        readerScreen && !drag.verticalPan ? drag.top : drag.top - dy / drag.zoom,
      );
      event.preventDefault();
    }

    function up(event: PointerEvent): void {
      if (!drag || event.pointerId !== drag.pointerId) return;
      const { page } = drag;
      const dx = event.clientX - drag.x;
      const dy = event.clientY - drag.y;
      const moved = drag.moved || Math.hypot(dx, dy) >= DRAG_THRESHOLD;
      const swipe = Math.abs(dx) >= Math.max(40, viewport.clientWidth * 0.1) && Math.abs(dx) > Math.abs(dy);
      finish();
      const verticalPan = !!readerScreen && Math.abs(dy) >= DRAG_THRESHOLD && Math.abs(dy) > Math.abs(dx);
      if (readerScreen && moved && !verticalPan && !(swipe && turn(page, dx < 0 ? 1 : -1))) settle(page);
      if (!moved || verticalPan) scroll = undefined;
      if (moved) {
        suppressClick = true;
        event.preventDefault();
      }
    }

    function cancel(event: PointerEvent): void {
      if (event.pointerId !== drag?.pointerId) return;
      const { page, moved, verticalPan } = drag;
      finish();
      if (readerScreen && moved && !verticalPan) settle(page);
      if (verticalPan) scroll = undefined;
    }

    function lostCapture(event: PointerEvent): void {
      if (event.target === viewport) cancel(event);
    }

    function click(event: MouseEvent): void {
      if (suppressClick) {
        suppressClick = false;
        event.preventDefault();
        event.stopPropagation();
        return;
      }
      if (!readerScreen) return;
      const rect = viewport.getBoundingClientRect();
      const fraction = (event.clientX - rect.left) / rect.width;
      if (fraction > 0.15 && fraction < 0.85) return;
      if (frame === undefined) scroll = undefined;
      turn(currentPage(), fraction <= 0.15 ? -1 : 1);
      event.preventDefault();
      event.stopPropagation();
    }

    if (enabled) {
      viewport.addEventListener("pointerdown", down);
      viewport.addEventListener("pointermove", move);
      viewport.addEventListener("pointerup", up);
      viewport.addEventListener("pointercancel", cancel);
      viewport.addEventListener("lostpointercapture", lostCapture);
      viewport.addEventListener("click", click, true);
    }
    return () => {
      finish();
      stopAnimation();
      viewport.removeEventListener("pointerdown", down);
      viewport.removeEventListener("pointermove", move);
      viewport.removeEventListener("pointerup", up);
      viewport.removeEventListener("pointercancel", cancel);
      viewport.removeEventListener("lostpointercapture", lostCapture);
      viewport.removeEventListener("click", click, true);
      viewport.style.cursor = previousCursor;
      viewport.style.touchAction = previousTouchAction;
    };
  }, [canvasRef, enabled, readerScreen]);

  return null;
}
