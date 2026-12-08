import { useEffect } from "react";
import type { DisplayList } from "@viritura/renderer";
import type { WriteViewMode } from "@viritura/ui";
import { reportLocalViewport, useLiveSessionStore } from "../../live";
import { measuresInViewport } from "./viewportMeasure";

const REPORT_DELAY_MS = 150;

interface ViewportMeasureReportArgs {
  readonly enabled: boolean;
  readonly displayListRef: { readonly current: DisplayList | null };
  readonly displayListVersion: number;
  /** Changes when initial or fast layout replaces the display list without bumping the version. */
  readonly contentSize: { readonly width: number; readonly height: number };
  readonly containerRef: { readonly current: HTMLElement | null };
  readonly viewport: { readonly zoom: number; readonly scrollX: number; readonly scrollY: number };
  readonly viewMode: WriteViewMode;
}

/** While a live session is open, publish which measures the local viewport shows. */
export function useViewportMeasureReport({
  enabled,
  displayListRef,
  displayListVersion,
  contentSize,
  containerRef,
  viewport,
  viewMode,
}: ViewportMeasureReportArgs): void {
  const live = useLiveSessionStore((s) => s.session !== null);
  const active = enabled && live;

  useEffect(() => {
    if (!active) return;
    const timer = setTimeout(() => {
      const displayList = displayListRef.current;
      const container = containerRef.current;
      if (!displayList || !container || viewport.zoom <= 0) return;
      reportLocalViewport(
        measuresInViewport(
          displayList,
          {
            x: viewport.scrollX,
            y: viewport.scrollY,
            width: container.clientWidth / viewport.zoom,
            height: container.clientHeight / viewport.zoom,
          },
          viewMode,
        ),
      );
    }, REPORT_DELAY_MS);
    return () => clearTimeout(timer);
  }, [active, displayListRef, displayListVersion, contentSize, containerRef, viewport, viewMode]);

  useEffect(() => {
    if (!active) return;
    return () => reportLocalViewport(null);
  }, [active]);
}
