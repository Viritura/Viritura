import { useEffect, useRef } from "react";

export const SCORE_PAGE_WIDTH = 816;
export const SCORE_PAGE_HEIGHT = 1056;

const VIEWPORT_GUTTER = 16;
const MAX_PAGE_PREVIEW_WIDTH = 440;
const HOLD_DELAY_MS = 300;
const HOLD_MOVEMENT_PX = 10;
const SCORE_LINK = ".page-turn-score-link";

function previewPosition(bounds: DOMRect, pageCount: number) {
  const { clientHeight, clientWidth } = document.documentElement;
  const aspect = (pageCount * SCORE_PAGE_WIDTH) / SCORE_PAGE_HEIGHT;
  const maxWidth = Math.min(
    pageCount * MAX_PAGE_PREVIEW_WIDTH,
    clientWidth - 2 * VIEWPORT_GUTTER,
    (clientHeight - 2 * VIEWPORT_GUTTER) * aspect,
  );
  const leftRoom = bounds.left - VIEWPORT_GUTTER;
  const rightRoom = clientWidth - bounds.right - VIEWPORT_GUTTER;
  const adjacentWidth = Math.min(maxWidth, Math.max(leftRoom, rightRoom));
  const overlaps = pageCount > 1 && adjacentWidth < maxWidth;
  const width = overlaps ? maxWidth : adjacentWidth;
  if (width <= bounds.width) return;

  const left = overlaps
    ? Math.max(
        VIEWPORT_GUTTER,
        Math.min(bounds.left + (bounds.width - width) / 2, clientWidth - width - VIEWPORT_GUTTER),
      )
    : rightRoom >= width
      ? bounds.right
      : bounds.left - width;
  const top = Math.min(clientHeight - width / aspect - VIEWPORT_GUTTER, Math.max(VIEWPORT_GUTTER, bounds.top));
  return { width, left, top, overlaps };
}

export function usePageTurnScoreZoom() {
  const sectionRef = useRef<HTMLElement>(null);

  useEffect(() => {
    const section = sectionRef.current;
    const preview = section?.querySelector<HTMLElement>(".page-turn-score-zoom");
    if (!section || !preview || typeof preview.showPopover !== "function") return;

    let activeGroup: Element | undefined;
    let activePointer: { id: number; link: HTMLAnchorElement; x: number; y: number; cancelled: boolean } | undefined;
    let pressTimer: number | undefined;
    let suppressedLink: HTMLAnchorElement | undefined;
    let contextMenuLink: HTMLAnchorElement | undefined;
    let suppressTimer: number | undefined;
    const close = () => {
      activeGroup = undefined;
      if (preview.matches(":popover-open")) preview.hidePopover();
    };
    const cancelPress = () => {
      window.clearTimeout(pressTimer);
      if (activePointer) activePointer.cancelled = true;
      close();
    };

    const show = (group: Element, centered = false) => {
      const links =
        group instanceof HTMLAnchorElement ? [group] : [...group.querySelectorAll<HTMLAnchorElement>(SCORE_LINK)];
      const { clientWidth, clientHeight } = document.documentElement;
      const width = Math.min(
        MAX_PAGE_PREVIEW_WIDTH,
        clientWidth - 2 * VIEWPORT_GUTTER,
        ((clientHeight - 2 * VIEWPORT_GUTTER) * SCORE_PAGE_WIDTH) / SCORE_PAGE_HEIGHT,
      );
      const position = centered
        ? {
            width,
            left: (clientWidth - width) / 2,
            top: (clientHeight - (width * SCORE_PAGE_HEIGHT) / SCORE_PAGE_WIDTH) / 2,
            overlaps: true,
          }
        : previewPosition(group.getBoundingClientRect(), links.length);
      if (!position || position.width <= 0) return false;
      const { left, top, overlaps } = position;
      activeGroup = group;
      preview.replaceChildren(
        ...links.map(({ href }) => {
          const image = new Image(SCORE_PAGE_WIDTH, SCORE_PAGE_HEIGHT);
          image.alt = "";
          image.src = href;
          return image;
        }),
      );
      preview.style.width = `${position.width}px`;
      preview.style.left = `${left}px`;
      preview.style.top = `${top}px`;
      preview.toggleAttribute("data-overlap", overlaps);
      if (!preview.matches(":popover-open")) preview.showPopover();
      return true;
    };

    const openOnHover = (event: PointerEvent) => {
      if (event.pointerType !== "mouse" || !(event.target instanceof Element)) return;
      if (preview.contains(event.target)) return;
      const group = event.target.closest("figure:has(> .page-turn-spread)") ?? event.target.closest(SCORE_LINK);
      const previous = event.relatedTarget;
      if (
        !group ||
        (previous instanceof Node &&
          (group.contains(previous) || (group === activeGroup && preview.contains(previous))))
      ) {
        return;
      }
      show(group);
    };

    const closeOnExit = (event: PointerEvent) => {
      if (!(event.target instanceof Node)) return;
      if (!activeGroup || (!preview.contains(event.target) && !activeGroup.contains(event.target))) return;
      const next = event.relatedTarget;
      if (next instanceof Node && (preview.contains(next) || activeGroup.contains(next))) return;
      close();
    };

    const listeners = new AbortController();
    const { signal } = listeners;
    section.addEventListener("pointerover", openOnHover, { signal });
    section.addEventListener("pointerout", closeOnExit, { signal });
    section.addEventListener(
      "pointerdown",
      (event) => {
        if (
          event.pointerType === "mouse" ||
          !event.isPrimary ||
          event.button !== 0 ||
          !(event.target instanceof Element)
        )
          return;
        const link = event.target.closest<HTMLAnchorElement>(SCORE_LINK);
        if (!link) return;
        window.clearTimeout(pressTimer);
        window.clearTimeout(suppressTimer);
        suppressedLink = undefined;
        contextMenuLink = link;
        activePointer = { id: event.pointerId, link, x: event.clientX, y: event.clientY, cancelled: false };
        pressTimer = window.setTimeout(() => {
          if (activePointer?.id === event.pointerId && !activePointer.cancelled) show(link, true);
        }, HOLD_DELAY_MS);
        event.preventDefault();
      },
      { signal },
    );
    window.addEventListener(
      "pointermove",
      (event) => {
        if (
          event.pointerId === activePointer?.id &&
          Math.hypot(event.clientX - activePointer.x, event.clientY - activePointer.y) > HOLD_MOVEMENT_PX
        )
          cancelPress();
      },
      { signal, passive: true },
    );
    const finishPress = (event: PointerEvent) => {
      if (event.pointerId !== activePointer?.id) return;
      window.clearTimeout(pressTimer);
      suppressedLink = activePointer.link;
      activePointer = undefined;
      window.clearTimeout(suppressTimer);
      suppressTimer = window.setTimeout(() => {
        suppressedLink = undefined;
        contextMenuLink = undefined;
      }, 1000);
      close();
    };
    window.addEventListener("pointerup", finishPress, { signal });
    window.addEventListener("pointercancel", finishPress, { signal });
    section.addEventListener(
      "click",
      (event) => {
        if (
          event.detail === 0 ||
          event.metaKey ||
          event.ctrlKey ||
          event.shiftKey ||
          event.altKey ||
          !(event.target instanceof Node) ||
          !suppressedLink?.contains(event.target)
        )
          return;
        event.preventDefault();
        suppressedLink = undefined;
      },
      { signal },
    );
    section.addEventListener(
      "contextmenu",
      (event) => {
        if ("pointerType" in event && event.pointerType === "mouse") return;
        if (contextMenuLink && event.target instanceof Node && contextMenuLink.contains(event.target))
          event.preventDefault();
      },
      { signal },
    );
    section.addEventListener(
      "focusin",
      (event) => {
        if (!(event.target instanceof Element)) return;
        const link = event.target.closest<HTMLAnchorElement>(SCORE_LINK);
        if (link) show(link, true);
      },
      { signal },
    );
    section.addEventListener(
      "focusout",
      (event) => {
        if (activeGroup && event.target instanceof Node && activeGroup.contains(event.target)) close();
      },
      { signal },
    );
    window.addEventListener("resize", cancelPress, { signal });
    window.addEventListener("scroll", cancelPress, { signal, passive: true });
    window.addEventListener("blur", cancelPress, { signal });
    return () => {
      window.clearTimeout(pressTimer);
      window.clearTimeout(suppressTimer);
      listeners.abort();
      close();
    };
  }, []);

  return sectionRef;
}
