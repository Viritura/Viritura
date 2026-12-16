import type { RefObject } from "react";
import type { WriteStatusBarProps } from "@viritura/ui";
import type { ScoreCanvasHandle } from "../components/ScoreCanvas";
import { formatZoomPercent } from "../zoomScale";
import { MIN_ZOOM, MAX_ZOOM } from "../viewport";

type StatusBarZoomProps = Pick<
  WriteStatusBarProps,
  "zoom" | "zoomLabel" | "minZoom" | "maxZoom" | "onZoomChange" | "onResetZoom"
>;

export function statusBarZoomProps(
  currentZoom: number,
  canvasRef: RefObject<ScoreCanvasHandle | null>,
): StatusBarZoomProps {
  return {
    zoom: currentZoom,
    zoomLabel: formatZoomPercent(currentZoom),
    minZoom: MIN_ZOOM,
    maxZoom: MAX_ZOOM,
    onZoomChange: (zoom) => canvasRef.current?.setZoom(zoom),
    onResetZoom: () => canvasRef.current?.resetViewport(),
  };
}
