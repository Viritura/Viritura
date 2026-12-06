import { useCallback, useRef } from "react";
import type { PointerEvent as ReactPointerEvent } from "react";

const STRING_SELECTOR = "[data-string-index]";

const VIBRATION: Keyframe[] = [
  { transform: "translateY(0)" },
  { transform: "translateY(-1.5px)" },
  { transform: "translateY(1.5px)" },
  { transform: "translateY(-1px)" },
  { transform: "translateY(0.5px)" },
  { transform: "translateY(0)" },
];

function vibrate(row: Element | undefined): void {
  const string = row?.querySelector<HTMLElement>("[data-string-line]");
  if (!string || typeof string.animate !== "function") return;
  if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;
  string.animate(VIBRATION, { duration: 260, easing: "ease-out" });
}

function rowAt(rows: readonly Element[], clientY: number): number {
  return rows.findIndex((row) => {
    const { top, bottom } = row.getBoundingClientRect();
    return clientY >= top && clientY < bottom;
  });
}

export interface StrumHandlers {
  onPointerDown: (event: ReactPointerEvent<HTMLElement>) => void;
  onPointerMove: (event: ReactPointerEvent<HTMLElement>) => void;
  onPointerUp: (event: ReactPointerEvent<HTMLElement>) => void;
  onPointerCancel: (event: ReactPointerEvent<HTMLElement>) => void;
}

/**
 * Press on a string's neck to pluck it, then keep holding and sweep across the
 * other strings to strum them, as on the instrument. Strings skipped by a fast
 * sweep still sound, in order.
 */
export function useStrum(onPluck: (index: number) => void): StrumHandlers {
  const lastIndex = useRef<number | null>(null);

  const pluck = useCallback(
    (rows: readonly Element[], index: number) => {
      vibrate(rows[index]);
      onPluck(index);
    },
    [onPluck],
  );

  const onPointerDown = useCallback(
    (event: ReactPointerEvent<HTMLElement>) => {
      if (event.button !== 0) return;
      const neck = (event.target as Element).closest(STRING_SELECTOR);
      if (!neck || !event.currentTarget.contains(neck)) return;
      event.preventDefault();
      event.currentTarget.setPointerCapture?.(event.pointerId);
      const index = Number(neck.getAttribute("data-string-index"));
      lastIndex.current = index;
      pluck(Array.from(event.currentTarget.children), index);
    },
    [pluck],
  );

  const onPointerMove = useCallback(
    (event: ReactPointerEvent<HTMLElement>) => {
      const from = lastIndex.current;
      if (from === null) return;
      const rows = Array.from(event.currentTarget.children);
      const to = rowAt(rows, event.clientY);
      if (to < 0 || to === from) return;
      const step = to > from ? 1 : -1;
      for (let i = from + step; i !== to + step; i += step) pluck(rows, i);
      lastIndex.current = to;
    },
    [pluck],
  );

  const end = useCallback((event: ReactPointerEvent<HTMLElement>) => {
    lastIndex.current = null;
    if (event.currentTarget.hasPointerCapture?.(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
  }, []);

  return { onPointerDown, onPointerMove, onPointerUp: end, onPointerCancel: end };
}
