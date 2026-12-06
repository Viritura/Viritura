import type { DisplayList, MeasureBounds } from "@viritura/renderer";
import { computePagePlacements } from "./viewportGeometry";
import type { PagePlacement } from "./viewportGeometry";

type ViewMode = "page" | "spread" | "spread-h" | "horizon";

/** Score-space rectangle, such as the area visible in the canvas viewport. */
interface ViewportRect {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

type Rect = ViewportRect;

/** Measure nearest the viewport center, plus every measure that intersects the viewport. */
interface ViewportMeasures {
  readonly measureIndex: number;
  /** Sorted, de-duplicated measure indices with any visible area. */
  readonly visibleMeasureIndices: readonly number[];
}

/** Translation from engine coordinates to visual coordinates for content at `engineY`. */
export function engineToVisualOffset(
  placements: readonly PagePlacement[],
  engineY: number,
): { dx: number; dy: number } {
  const placement = placements.find(
    (page) => engineY >= page.engineYOffset && engineY < page.engineYOffset + page.height,
  );
  if (!placement) return { dx: 0, dy: 0 };
  return { dx: placement.x, dy: placement.y - placement.engineYOffset };
}

function visualRect(bound: MeasureBounds, placements: readonly PagePlacement[]): Rect {
  const { dx, dy } = engineToVisualOffset(placements, bound.y + bound.height / 2);
  return { x: bound.x + dx, y: bound.y + dy, width: bound.width, height: bound.height };
}

function distanceToRect(px: number, py: number, rect: Rect): number {
  const dx = Math.max(rect.x - px, 0, px - (rect.x + rect.width));
  const dy = Math.max(rect.y - py, 0, py - (rect.y + rect.height));
  return Math.hypot(dx, dy);
}

function intersects(a: Rect, b: Rect): boolean {
  return a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
}

/**
 * Inverse of `scrollToMeasure`: find the measure nearest the center of the
 * visible score area. Measures containing the center have distance zero;
 * ties resolve to the lower measure index.
 */
export function measuresInViewport(
  displayList: DisplayList,
  viewport: ViewportRect,
  viewMode: ViewMode,
): ViewportMeasures | null {
  const bounds = displayList.measureBounds;
  if (!bounds?.length) return null;
  const placements = computePagePlacements(displayList, viewMode);
  const centerX = viewport.x + viewport.width / 2;
  const centerY = viewport.y + viewport.height / 2;
  let nearest: { index: number; distance: number } | null = null;
  const visible = new Set<number>();
  for (const bound of bounds) {
    const rect = visualRect(bound, placements);
    if (intersects(rect, viewport)) visible.add(bound.index);
    const distance = distanceToRect(centerX, centerY, rect);
    if (!nearest || distance < nearest.distance || (distance === nearest.distance && bound.index < nearest.index)) {
      nearest = { index: bound.index, distance };
    }
  }
  if (!nearest) return null;
  return {
    measureIndex: nearest.index,
    visibleMeasureIndices: [...visible].sort((a, b) => a - b),
  };
}
