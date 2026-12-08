import { useEffect, useRef, useState } from "react";

/** Distance from the bottom of the viewport within which the status pill reveals. */
const STATUS_REVEAL_DISTANCE_PX = 120;

/**
 * Reveals the floating status pill while the cursor is near the bottom of the viewport and
 * hides it when the cursor leaves the document. Touch taps near the bottom reveal it
 * until a tap elsewhere. The initial reveal tap does not activate the score underneath.
 */
export function useStatusBarReveal(enabled = true): boolean {
  const [visible, setVisible] = useState(false);
  const shown = useRef(false);
  useEffect(() => {
    if (!enabled) return;
    let touchStart: { id: number; x: number; y: number; hidden: boolean } | undefined;
    let touchTap: { hidden: boolean } | undefined;
    const reveal = (next: boolean) => {
      shown.current = next;
      setVisible(next);
    };
    const onMove = (e: MouseEvent) => {
      reveal(window.innerHeight - e.clientY < STATUS_REVEAL_DISTANCE_PX);
    };
    const onDown = (e: PointerEvent) => {
      touchTap = undefined;
      touchStart =
        e.pointerType === "touch" ? { id: e.pointerId, x: e.clientX, y: e.clientY, hidden: !shown.current } : undefined;
    };
    const onUp = (e: PointerEvent) => {
      if (touchStart?.id === e.pointerId && Math.hypot(e.clientX - touchStart.x, e.clientY - touchStart.y) < 8) {
        touchTap = { hidden: touchStart.hidden };
      }
      touchStart = undefined;
    };
    const onClick = (e: MouseEvent) => {
      const tap = touchTap;
      touchTap = undefined;
      if (!tap || e.detail === 0) return;
      const near = window.innerHeight - e.clientY < STATUS_REVEAL_DISTANCE_PX;
      reveal(near);
      const fromScore = e.target instanceof Element && e.target.closest('canvas[role="application"]');
      if (near && tap.hidden && fromScore) {
        e.preventDefault();
        e.stopPropagation();
      }
    };
    const onCancel = () => {
      touchStart = undefined;
      touchTap = undefined;
    };
    const onLeave = () => {
      onCancel();
      reveal(false);
    };
    window.addEventListener("mousemove", onMove);
    window.addEventListener("pointerdown", onDown, true);
    window.addEventListener("pointerup", onUp, true);
    window.addEventListener("pointercancel", onCancel, true);
    window.addEventListener("click", onClick, true);
    document.addEventListener("mouseleave", onLeave);
    return () => {
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("pointerdown", onDown, true);
      window.removeEventListener("pointerup", onUp, true);
      window.removeEventListener("pointercancel", onCancel, true);
      window.removeEventListener("click", onClick, true);
      document.removeEventListener("mouseleave", onLeave);
    };
  }, [enabled]);
  return enabled && visible;
}
