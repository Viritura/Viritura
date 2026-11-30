import { useEffect, useState } from "react";

/** Distance from the bottom of the viewport within which the status pill reveals. */
const STATUS_REVEAL_DISTANCE_PX = 120;

/**
 * Reveals the floating status pill while the cursor is near the bottom of the viewport and
 * hides it when the cursor leaves the document. Listeners attach only while `enabled`.
 */
export function useStatusBarReveal(enabled = true): boolean {
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    if (!enabled) return;
    const onMove = (e: MouseEvent) => {
      setVisible(window.innerHeight - e.clientY < STATUS_REVEAL_DISTANCE_PX);
    };
    const onLeave = () => setVisible(false);
    window.addEventListener("mousemove", onMove);
    document.addEventListener("mouseleave", onLeave);
    return () => {
      window.removeEventListener("mousemove", onMove);
      document.removeEventListener("mouseleave", onLeave);
    };
  }, [enabled]);
  return visible;
}
