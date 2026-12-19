import { useEffect, useRef, useState } from "react";
import { useReducedMotion } from "./useReducedMotion";

const COMPARISON_INTERVAL_MS = 3000;

export function usePageTurnComparison(count: number, exploring: boolean) {
  const [index, setIndex] = useState(-1);
  const [playOverride, setPlayOverride] = useState<boolean>();
  const [inView, setInView] = useState(false);
  const figureRef = useRef<HTMLElement>(null);
  const reducedMotion = useReducedMotion();
  const playing = playOverride ?? !reducedMotion;

  useEffect(() => {
    const figure = figureRef.current;
    if (!figure || typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver(([entry]) => setInView(entry.isIntersecting), { threshold: 0.25 });
    observer.observe(figure);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (!playing || (!inView && typeof IntersectionObserver !== "undefined") || exploring) return;
    const timer = window.setTimeout(
      () => setIndex((current) => (current + 1) % count),
      index < 0 ? 0 : COMPARISON_INTERVAL_MS,
    );
    return () => window.clearTimeout(timer);
  }, [playing, inView, exploring, index, count]);

  return {
    figureRef,
    index,
    playing,
    pause: () => setPlayOverride(false),
    previous: () => {
      setPlayOverride(false);
      setIndex((current) => (current < 0 ? count - 1 : (current - 1 + count) % count));
    },
    next: () => {
      setPlayOverride(false);
      setIndex((current) => (current + 1) % count);
    },
    toggle: () => setPlayOverride(!playing),
  };
}
