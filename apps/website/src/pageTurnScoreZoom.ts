import { useEffect, useRef } from "react";

export const SCORE_PAGE_WIDTH = 816;
export const SCORE_PAGE_HEIGHT = 1056;

const VIEWPORT_GUTTER = 16;
const MAX_PREVIEW_WIDTH = 440;

export function usePageTurnScoreZoom() {
  const sectionRef = useRef<HTMLElement>(null);

  useEffect(() => {
    const section = sectionRef.current;
    const preview = section?.querySelector<HTMLImageElement>(".page-turn-score-zoom");
    if (!section || !preview || typeof preview.showPopover !== "function") return;

    let activeLink: HTMLAnchorElement | undefined;
    const close = () => {
      if (preview.matches(":popover-open")) preview.hidePopover();
    };

    const open = (event: PointerEvent) => {
      if (event.pointerType !== "mouse" || !(event.target instanceof Element)) return;
      const link = event.target.closest<HTMLAnchorElement>(".page-turn-score-link");
      const previous = event.relatedTarget;
      if (!link || (previous instanceof Node && link.contains(previous)) || previous === preview) return;

      const bounds = link.getBoundingClientRect();
      const { clientHeight, clientWidth } = document.documentElement;
      const leftRoom = bounds.left - VIEWPORT_GUTTER;
      const rightRoom = clientWidth - bounds.right - VIEWPORT_GUTTER;
      const width = Math.min(
        MAX_PREVIEW_WIDTH,
        Math.max(leftRoom, rightRoom),
        ((clientHeight - 2 * VIEWPORT_GUTTER) * SCORE_PAGE_WIDTH) / SCORE_PAGE_HEIGHT,
      );
      if (width <= bounds.width) return;

      const height = (width * SCORE_PAGE_HEIGHT) / SCORE_PAGE_WIDTH;
      const left = rightRoom >= width ? bounds.right : bounds.left - width;
      const top = Math.min(clientHeight - height - VIEWPORT_GUTTER, Math.max(VIEWPORT_GUTTER, bounds.top));
      activeLink = link;
      preview.src = link.href;
      preview.style.width = `${width}px`;
      preview.style.left = `${left}px`;
      preview.style.top = `${top}px`;
      if (!preview.matches(":popover-open")) preview.showPopover();
    };

    const closeOnExit = (event: PointerEvent) => {
      if (!(event.target instanceof Node)) return;
      if (event.target !== preview && !activeLink?.contains(event.target)) return;
      const next = event.relatedTarget;
      if (next === preview || (next instanceof Node && activeLink?.contains(next))) return;
      close();
    };

    const listeners = new AbortController();
    const { signal } = listeners;
    section.addEventListener("pointerover", open, { signal });
    section.addEventListener("pointerout", closeOnExit, { signal });
    window.addEventListener("resize", close, { signal });
    window.addEventListener("scroll", close, { signal, passive: true });
    return () => listeners.abort();
  }, []);

  return sectionRef;
}
