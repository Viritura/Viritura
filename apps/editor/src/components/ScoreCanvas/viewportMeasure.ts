import type { DisplayList, MeasureBounds } from "@viritura/renderer";
import type { WriteViewMode } from "@viritura/ui";
import { computePagePlacements, placementCommandOffset } from "./viewportGeometry";
import type { PagePlacement } from "./viewportGeometry";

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
  /** Visible local staff slots, preserving each source part within condensed staves. */
  readonly visibleCursorStaffs: readonly {
    measureIndex: number;
    partIndex: number;
    staffIndex: number;
    staffCount: number;
  }[];
}

/** Translation from engine coordinates to visual coordinates for content at `engineY`. */
function engineToVisualOffset(placements: readonly PagePlacement[], engineY: number): { dx: number; dy: number } {
  const placement = placements.find(
    (page) => engineY >= page.engineYOffset && engineY < page.engineYOffset + page.height,
  );
  if (!placement) return { dx: 0, dy: 0 };
  return placementCommandOffset(placement);
}

export function measureProjection(displayList: DisplayList, viewMode: WriteViewMode) {
  const placements = computePagePlacements(displayList, viewMode);
  const placementBySystem = new Map<number, PagePlacement>();
  if (viewMode === "reader-page" || viewMode === "reader-spread") {
    // Expanded reader frames can overlap in engine Y; the owning system disambiguates them.
    for (const placement of placements) {
      for (const systemIndex of displayList.pages?.[placement.pageIndex]?.systemIndices ?? []) {
        placementBySystem.set(systemIndex, placement);
      }
    }
  }
  return (engineY: number, systemIndex?: number) => {
    const placement = systemIndex === undefined ? undefined : placementBySystem.get(systemIndex);
    return placement ? placementCommandOffset(placement) : engineToVisualOffset(placements, engineY);
  };
}

function visualRect(bound: MeasureBounds, project: ReturnType<typeof measureProjection>): Rect {
  const { dx, dy } = project(bound.y + bound.height / 2, bound.systemIndex);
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
  viewMode: WriteViewMode,
): ViewportMeasures | null {
  const bounds = displayList.measureBounds;
  if (!bounds?.length) return null;
  const project = measureProjection(displayList, viewMode);
  const centerX = viewport.x + viewport.width / 2;
  const centerY = viewport.y + viewport.height / 2;
  let nearest: { index: number; distance: number } | null = null;
  const visible = new Set<number>();
  const visibleBounds = new Set<MeasureBounds>();
  for (const bound of bounds) {
    const rect = visualRect(bound, project);
    if (intersects(rect, viewport)) {
      visible.add(bound.index);
      visibleBounds.add(bound);
    }
    const distance = distanceToRect(centerX, centerY, rect);
    if (!nearest || distance < nearest.distance || (distance === nearest.distance && bound.index < nearest.index)) {
      nearest = { index: bound.index, distance };
    }
  }
  if (!nearest) return null;
  const boundsByPart = new Map<string, { measureIndex: number; partIndex: number; bounds: MeasureBounds[] }>();
  for (const bound of bounds) {
    const partIndices = new Set([bound.partIndex, ...(bound.sourcePartIndices ?? [])]);
    for (const partIndex of partIndices) {
      const key = `${bound.index}:${partIndex}`;
      const entry = boundsByPart.get(key) ?? { measureIndex: bound.index, partIndex, bounds: [] };
      entry.bounds.push(bound);
      boundsByPart.set(key, entry);
    }
  }
  const visibleCursorStaffs: Array<{
    measureIndex: number;
    partIndex: number;
    staffIndex: number;
    staffCount: number;
  }> = [];
  for (const entry of boundsByPart.values()) {
    entry.bounds.sort((left, right) => left.y - right.y);
    entry.bounds.forEach((bound, staffIndex) => {
      if (visibleBounds.has(bound)) {
        visibleCursorStaffs.push({
          measureIndex: entry.measureIndex,
          partIndex: entry.partIndex,
          staffIndex,
          staffCount: entry.bounds.length,
        });
      }
    });
  }
  visibleCursorStaffs.sort(
    (left, right) =>
      left.measureIndex - right.measureIndex || left.partIndex - right.partIndex || left.staffIndex - right.staffIndex,
  );
  return {
    measureIndex: nearest.index,
    visibleMeasureIndices: [...visible].sort((a, b) => a - b),
    visibleCursorStaffs,
  };
}
