import { useEffect, useRef, useState, type RefObject } from "react";
import type { PanelSide } from "@viritura/ui";

/** Distance from the bottom of the viewport within which the status pill reveals. */
const STATUS_REVEAL_DISTANCE_PX = 120;

/**
 * Reveals the floating status pill while the cursor is near its viewport edge and
 * hides it when the cursor leaves the document. Touch taps near the edge reveal it
 * until a tap elsewhere. The initial reveal tap does not activate the score underneath.
 */
export function useStatusBarReveal(
  enabled = true,
  side: PanelSide = "bottom",
  workspace?: RefObject<HTMLDivElement | null>,
): boolean {
  const [visibleSide, setVisibleSide] = useState<PanelSide | null>(null);
  const shown = useRef(false);
  useEffect(() => {
    if (!enabled) return;
    let touchStart: { id: number; x: number; y: number; hidden: boolean } | undefined;
    let touchTap: { hidden: boolean } | undefined;
    const reveal = (next: boolean) => {
      shown.current = next;
      setVisibleSide(next ? side : null);
    };
    const isNear = ({ clientX, clientY }: MouseEvent) => {
      const shell = workspace?.current;
      const zone = shell?.querySelector("[data-workspace-status-zone]");
      const status = zone?.getBoundingClientRect();
      if (
        status &&
        status.width > 0 &&
        status.height > 0 &&
        clientX >= status.left &&
        clientX <= status.right &&
        clientY >= status.top &&
        clientY <= status.bottom
      )
        return true;
      const bounds = shell?.getBoundingClientRect();
      if (side === "left") return clientX - (bounds?.left ?? 0) < STATUS_REVEAL_DISTANCE_PX;
      if (side === "right") return (bounds?.right ?? window.innerWidth) - clientX < STATUS_REVEAL_DISTANCE_PX;
      return (bounds?.bottom ?? window.innerHeight) - clientY < STATUS_REVEAL_DISTANCE_PX;
    };
    const onMove = (e: MouseEvent) => {
      reveal(isNear(e));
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
      const near = isNear(e);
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
      reveal(false);
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("pointerdown", onDown, true);
      window.removeEventListener("pointerup", onUp, true);
      window.removeEventListener("pointercancel", onCancel, true);
      window.removeEventListener("click", onClick, true);
      document.removeEventListener("mouseleave", onLeave);
    };
  }, [enabled, side, workspace]);
  return enabled && visibleSide === side;
}
