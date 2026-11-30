import { useCallback, useRef } from "react";
import { isTileCacheDisabled, markPerformance, measurePerformance, type TileCache } from "@viritura/renderer";

export function useCanvasRepaint(
  paintNow: (forceDirect?: boolean) => void,
  paintNowRef: { current: (forceDirect?: boolean) => void },
  tileCacheRef: { current: TileCache },
): { repaint: () => void; cancelRepaint: () => void } {
  const rafRef = useRef(0);
  const zoomTileTimerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  const cancelRepaint = useCallback(() => {
    cancelAnimationFrame(rafRef.current);
    clearTimeout(zoomTileTimerRef.current);
  }, []);

  const repaint = useCallback(() => {
    cancelAnimationFrame(rafRef.current);
    rafRef.current = requestAnimationFrame(() => {
      markPerformance("viritura:raf-callback");
      if (performance.getEntriesByName("viritura:repaint-call", "mark").length > 0) {
        measurePerformance("viritura:raf-wait", "viritura:repaint-call", "viritura:raf-callback");
      } else {
        performance.clearMeasures("viritura:raf-wait");
      }
      paintNow();

      const renderPending = () => {
        if (!isTileCacheDisabled() && tileCacheRef.current.hasPendingTiles) {
          rafRef.current = requestAnimationFrame(() => {
            paintNowRef.current();
            renderPending();
          });
        }
      };

      // Warm tiles after zoom settles, while also draining any current work.
      clearTimeout(zoomTileTimerRef.current);
      zoomTileTimerRef.current = setTimeout(() => {
        if (!isTileCacheDisabled()) {
          cancelAnimationFrame(rafRef.current);
          rafRef.current = requestAnimationFrame(() => {
            paintNowRef.current();
            renderPending();
          });
        }
      }, 150);
      renderPending();
    });
  }, [paintNow, paintNowRef, tileCacheRef]);

  return { repaint, cancelRepaint };
}
