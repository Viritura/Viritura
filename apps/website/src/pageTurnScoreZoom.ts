import { useEffect, useRef } from "react";

export const SCORE_PAGE_WIDTH = 816;
export const SCORE_PAGE_HEIGHT = 1056;

const VIEWPORT_GUTTER = 16;
const MAX_PAGE_PREVIEW_WIDTH = 440;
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
    const dialog = section?.querySelector<HTMLDialogElement>(".page-turn-score-dialog");
    const title = dialog?.querySelector<HTMLElement>(".page-turn-score-dialog-title");
    const image = dialog?.querySelector<HTMLImageElement>(".page-turn-score-dialog-image");
    const closeButton = dialog?.querySelector<HTMLButtonElement>(".page-turn-score-dialog-close");
    const scrollArea = dialog?.querySelector<HTMLElement>(".page-turn-score-dialog-scroll");
    if (
      !section ||
      !dialog ||
      !title ||
      !image ||
      !closeButton ||
      !scrollArea ||
      typeof dialog.showModal !== "function"
    )
      return;

    let opener: HTMLAnchorElement | undefined;
    const listeners = new AbortController();
    const { signal } = listeners;
    section.addEventListener(
      "click",
      (event) => {
        if (
          event.defaultPrevented ||
          event.button !== 0 ||
          event.metaKey ||
          event.ctrlKey ||
          event.shiftKey ||
          event.altKey
        )
          return;
        if (!(event.target instanceof Element)) return;
        const link = event.target.closest<HTMLAnchorElement>(SCORE_LINK);
        if (!link || dialog.open) return;
        const label = link.getAttribute("aria-label")?.replace("Open full-size score: ", "") ?? "score";
        title.textContent = `Score preview: ${label}`;
        image.src = link.href;
        image.alt = `Full-size score: ${label}`;
        opener = link;
        dialog.showModal();
        event.preventDefault();
        scrollArea.scrollTop = 0;
        scrollArea.scrollLeft = 0;
        closeButton.focus();
      },
      { signal },
    );
    closeButton.addEventListener("click", () => dialog.close(), { signal });
    dialog.addEventListener(
      "click",
      (event) => {
        if (event.target === dialog) dialog.close();
      },
      { signal },
    );
    dialog.addEventListener("close", () => opener?.focus({ preventScroll: true }), { signal });
    return () => listeners.abort();
  }, []);

  useEffect(() => {
    const section = sectionRef.current;
    const preview = section?.querySelector<HTMLElement>(".page-turn-score-zoom");
    if (!section || !preview || typeof preview.showPopover !== "function") return;

    let activeGroup: Element | undefined;
    const close = () => {
      activeGroup = undefined;
      if (preview.matches(":popover-open")) preview.hidePopover();
    };

    const open = (event: PointerEvent) => {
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

      const links =
        group instanceof HTMLAnchorElement ? [group] : [...group.querySelectorAll<HTMLAnchorElement>(SCORE_LINK)];
      const position = previewPosition(group.getBoundingClientRect(), links.length);
      if (!position) return;
      const { width, left, top, overlaps } = position;
      activeGroup = group;
      preview.replaceChildren(
        ...links.map(({ href }) => {
          const image = new Image(SCORE_PAGE_WIDTH, SCORE_PAGE_HEIGHT);
          image.alt = "";
          image.src = href;
          return image;
        }),
      );
      preview.style.width = `${width}px`;
      preview.style.left = `${left}px`;
      preview.style.top = `${top}px`;
      preview.toggleAttribute("data-overlap", overlaps);
      if (!preview.matches(":popover-open")) preview.showPopover();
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
    section.addEventListener("pointerover", open, { signal });
    section.addEventListener("pointerout", closeOnExit, { signal });
    window.addEventListener("resize", close, { signal });
    window.addEventListener("scroll", close, { signal, passive: true });
    return () => listeners.abort();
  }, []);

  return sectionRef;
}
