import { useCallback, useLayoutEffect, useRef, useState, type Dispatch, type SetStateAction } from "react";
import {
  clampScroll as clampScrollRaw,
  restScroll,
  type ViewportState,
  type ScrollAnchor,
  type ScrollAnchorAxes,
} from "../viewport";
import { getLifeSizeZoom } from "../zoomScale";
import { useViewportReclamp, useViewportWheel, useViewportPinch, useViewportMouseDrag } from "./useViewportEffects";
import { zoomViewportAt } from "./viewportGestures";

interface UseViewportOptions {
  contentWidth: number;
  contentHeight: number;
  /** Space before or after the content, in score units with a screen-size floor. */
  leadingContent?: ContentPadding;
  trailingContent?: ContentPadding;
  /** Content-space origin of painted content on the horizontal axis. */
  contentStartX?: number;
  /** Initial zoom level (default: LIFE_SIZE_ZOOM, so the score renders at ~physical size). */
  initialZoom?: number;
  /** Fixed viewport scale for responsive reading; scrolling remains enabled. */
  lockedZoom?: number;
  /** Lock horizontal scrolling and center content within these viewport insets. */
  lockedScrollX?: { left?: number; right?: number };
  /** Constrain vertical scroll using the proposed horizontal position and viewport dimensions. */
  constrainScrollY?: (y: number, x: number, width: number, height: number, zoom: number) => number;
  /** Where to anchor content within the viewport when it fits along an axis.
   *  Pass a single value to apply to both axes, or a per-axis object.
   *  Defaults to "center" on both axes. */
  scrollAnchor?: ScrollAnchor | ScrollAnchorAxes;
  /** Safe-area insets (in viewport CSS px) that floating UI panels occupy.
   *  When provided, the start-anchor padding uses these values so the
   *  default content position clears the panels. Has no effect on free
   *  panning — users can still scroll content under the panels. */
  safeArea?: { left?: number; top?: number; right?: number; bottom?: number };
  /**
   * Fired when a user gesture (wheel / drag / pinch) moves the viewport.
   * Used by follow-the-playhead to detach. Should be a stable reference.
   */
  onUserInteract?: () => void;
  /** Whether the shared mouse-drag handler owns panning. */
  mouseDragEnabled?: boolean;
}

interface ContentPadding {
  height: number;
  minPx: number;
  offset?: number;
}

interface UseViewportResult {
  viewport: ViewportState;
  /** Attach to the scrollable container element. */
  containerRef: React.RefObject<HTMLDivElement | null>;
  /** Whether the user is currently dragging to pan. */
  isDragging: boolean;
  /** Reset zoom to initial (life-size) and scroll to origin. */
  resetViewport: () => void;
  /** Set zoom programmatically (centered on viewport center). */
  setZoom: (zoom: number) => void;
  /** Set scroll position programmatically (clamped to content bounds). */
  setScroll: (x: number, y: number) => void;
  /** Set to true to temporarily suppress pan drag (e.g. during spanner handle drag). */
  dragLockRef: React.MutableRefObject<boolean>;
}

/**
 * Manages viewport scroll and zoom state for a canvas-based renderer.
 *
 * Handles:
 * - Mouse wheel vertical scroll
 * - Shift+wheel horizontal scroll
 * - Ctrl+wheel zoom (centered on cursor)
 * - Mouse drag to pan
 * - Pinch-to-zoom on touch devices
 * - Scroll clamping to content bounds
 */
function useContentPadding(padding: ContentPadding | undefined) {
  const { height, minPx, offset = 0 } = padding ?? { height: 0, minPx: 0 };
  return useCallback((zoom: number) => Math.max(0, offset + Math.max(height, minPx / zoom)), [height, minPx, offset]);
}

function restContentY(
  height: number,
  viewportHeight: number,
  zoom: number,
  leading: number,
  top: number,
  anchor: ScrollAnchor,
  startPad: number | undefined,
) {
  if (leading === 0) return restScroll(height, viewportHeight, zoom, anchor, startPad);
  return restScroll(height + leading, viewportHeight - top, zoom, anchor, 0) - leading - top / zoom;
}

export function useViewport({
  contentWidth,
  contentHeight,
  leadingContent,
  trailingContent,
  contentStartX = 0,
  initialZoom = getLifeSizeZoom(),
  lockedZoom,
  lockedScrollX,
  constrainScrollY,
  scrollAnchor = "center",
  safeArea,
  onUserInteract,
  mouseDragEnabled = true,
}: UseViewportOptions): UseViewportResult {
  const safeLeft = safeArea?.left ?? 0;
  const safeTop = safeArea?.top ?? 0;
  const safeRight = safeArea?.right ?? 0;
  const safeBottom = safeArea?.bottom ?? 0;
  const horizontalLocked = lockedScrollX !== undefined;
  const lockLeft = Math.max(0, lockedScrollX?.left ?? 0);
  const lockRight = Math.max(0, lockedScrollX?.right ?? 0);
  const [viewport, setRawViewport] = useState<ViewportState>({
    scrollX: safeLeft > 0 ? -safeLeft / initialZoom : 0,
    scrollY: safeTop > 0 ? -safeTop / initialZoom : 0,
    zoom: lockedZoom ?? initialZoom,
  });

  const containerRef = useRef<HTMLDivElement | null>(null);
  const hasUserPositionedViewportRef = useRef(false);
  const setViewport = useCallback<Dispatch<SetStateAction<ViewportState>>>(
    (update) => {
      setRawViewport((previous) => {
        const next = typeof update === "function" ? update(previous) : update;
        const el = containerRef.current;
        if (!el || !constrainScrollY) return next;
        const scrollY = constrainScrollY(next.scrollY, next.scrollX, el.clientWidth, el.clientHeight, next.zoom);
        return scrollY === next.scrollY ? next : { ...next, scrollY };
      });
    },
    [constrainScrollY],
  );

  // Bind clampScroll to the surrounding UI chrome so the scroll cap keeps
  // content inside the *unobstructed* region rather than behind panels.
  const anchorAxes: ScrollAnchorAxes =
    typeof scrollAnchor === "string" ? { x: scrollAnchor, y: scrollAnchor } : scrollAnchor;
  const startPadX = safeLeft > 0 ? safeLeft : undefined;
  const startPadY = safeTop > 0 ? safeTop : undefined;
  const leadingAtZoom = useContentPadding(leadingContent);
  const trailingAtZoom = useContentPadding(trailingContent);
  const clampScrollX = useCallback(
    (scroll: number, contentSize: number, viewportSize: number, zoom: number) => {
      if (horizontalLocked) {
        const usableWidth = viewportSize - lockLeft - lockRight;
        const centerX = usableWidth > 0 ? lockLeft + usableWidth / 2 : viewportSize / 2;
        return (contentStartX + contentSize) / 2 - centerX / zoom;
      }
      return clampScrollRaw(scroll, contentSize - contentStartX, viewportSize, zoom, {
        leading: safeLeft,
        trailing: safeRight,
        contentStart: contentStartX,
        edgeVisibleRatio: contentStartX > 0 ? 0.1 : undefined,
      });
    },
    [contentStartX, safeLeft, safeRight, horizontalLocked, lockLeft, lockRight],
  );
  const clampScrollY = useCallback(
    (scroll: number, contentSize: number, viewportSize: number, zoom: number) => {
      const leading = leadingAtZoom(zoom);
      return clampScrollRaw(scroll, leading + contentSize + trailingAtZoom(zoom), viewportSize, zoom, {
        leading: safeTop,
        trailing: safeBottom,
        contentStart: -leading,
      });
    },
    [safeTop, safeBottom, leadingAtZoom, trailingAtZoom],
  );

  const restScrollX = useCallback(
    (viewportSize: number, zoom: number) => restScroll(contentWidth, viewportSize, zoom, anchorAxes.x, startPadX),
    [contentWidth, anchorAxes.x, startPadX],
  );
  const restScrollY = useCallback(
    (viewportSize: number, zoom: number) =>
      restContentY(
        contentHeight + trailingAtZoom(zoom),
        viewportSize,
        zoom,
        leadingAtZoom(zoom),
        safeTop,
        anchorAxes.y,
        startPadY,
      ),
    [contentHeight, anchorAxes.y, startPadY, safeTop, leadingAtZoom, trailingAtZoom],
  );

  // Track drag/pan gesture state
  const [isDragging, setIsDragging] = useState(false);
  const dragRef = useRef<{ startX: number; startY: number } | null>(null);
  const dragLockRef = useRef(false);

  const effectDeps = {
    containerRef,
    contentWidth,
    contentHeight,
    clampScrollX,
    clampScrollY,
    setViewport,
    hasUserPositionedViewportRef,
    onUserInteract,
    zoomEnabled: lockedZoom === undefined,
  };

  useViewportReclamp({ ...effectDeps, restScrollX, restScrollY });
  useViewportWheel(effectDeps);
  useViewportPinch(effectDeps);
  useViewportMouseDrag({ ...effectDeps, dragRef, dragLockRef, setIsDragging, enabled: mouseDragEnabled });

  const resetViewport = useCallback(() => {
    // Re-read calibration so reset picks up any newly-saved value.
    const zoom = lockedZoom ?? initialZoom;
    hasUserPositionedViewportRef.current = false;
    const el = containerRef.current;
    if (!el) {
      setViewport({
        scrollX: safeLeft > 0 ? -safeLeft / zoom : 0,
        scrollY: safeTop > 0 ? -safeTop / zoom : 0,
        zoom,
      });
      return;
    }
    setViewport({
      scrollX: clampScrollX(restScrollX(el.clientWidth, zoom), contentWidth, el.clientWidth, zoom),
      scrollY: clampScrollY(restScrollY(el.clientHeight, zoom), contentHeight, el.clientHeight, zoom),
      zoom,
    });
  }, [
    initialZoom,
    lockedZoom,
    safeLeft,
    safeTop,
    clampScrollX,
    clampScrollY,
    restScrollX,
    restScrollY,
    contentWidth,
    contentHeight,
    setViewport,
  ]);

  const setZoomCentered = useCallback(
    (newZoom: number) => {
      const el = containerRef.current;
      if (!el) return;
      const vw = el.clientWidth;
      const vh = el.clientHeight;
      setViewport((prev) => {
        const targetZoom = lockedZoom ?? newZoom;
        if (targetZoom === prev.zoom) return prev;
        return zoomViewportAt(prev, vw / 2, vh / 2, targetZoom, {
          contentWidth,
          contentHeight,
          clientWidth: vw,
          clientHeight: vh,
          clampScrollX,
          clampScrollY,
        });
      });
    },
    [contentWidth, contentHeight, clampScrollX, clampScrollY, lockedZoom, setViewport],
  );

  useLayoutEffect(() => {
    if (lockedZoom !== undefined) setZoomCentered(lockedZoom);
  }, [lockedZoom, setZoomCentered]);

  const setScroll = useCallback(
    (x: number, y: number) => {
      const el = containerRef.current;
      if (!el) return;
      // Explicit navigation must survive a relayout instead of reverting to the default anchor.
      hasUserPositionedViewportRef.current = true;
      const vw = el.clientWidth;
      const vh = el.clientHeight;
      setViewport((prev) => ({
        scrollX: clampScrollX(x, contentWidth, vw, prev.zoom),
        scrollY: clampScrollY(y, contentHeight, vh, prev.zoom),
        zoom: prev.zoom,
      }));
    },
    [contentWidth, contentHeight, clampScrollX, clampScrollY, setViewport],
  );

  return {
    viewport,
    containerRef,
    isDragging,
    resetViewport,
    setZoom: setZoomCentered,
    setScroll,
    dragLockRef,
  };
}
