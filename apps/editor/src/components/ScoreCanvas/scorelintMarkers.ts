import type { Score } from "@viritura/core";
import {
  commandsForElement,
  paintElementHighlight,
  type BoundingBox,
  type DisplayList,
  type MeasureBounds,
} from "@viritura/renderer";
import type { WriteViewMode } from "@viritura/ui";
import type { IssueAnchor, IssueMarker } from "../../scorelint";
import { chordSelectionPoint } from "./elementSelection";
import { partLocalStaffIndex } from "./hitTesting";
import { measureProjection } from "./viewportMeasure";

interface MarkerGeometry {
  bounds: MeasureBounds;
  bbox?: BoundingBox;
}

interface GeometryIndex {
  measures: Map<number, MeasureBounds[]>;
  elements: Map<string, BoundingBox | null>;
}

const indexes = new WeakMap<DisplayList, GeometryIndex>();

function indexGeometry(displayList: DisplayList): GeometryIndex {
  const cached = indexes.get(displayList);
  if (cached) return cached;
  const measures = new Map<number, MeasureBounds[]>();
  const elements = new Map<string, BoundingBox | null>();
  for (const bound of displayList.measureBounds ?? []) {
    if (bound.isHidden || bound.ghostStaff) continue;
    const list = measures.get(bound.index);
    if (list) list.push(bound);
    else measures.set(bound.index, [bound]);
  }
  for (const { elementId, bbox } of displayList.elementBboxes ?? []) {
    elements.set(elementId, elements.has(elementId) ? null : bbox);
  }
  const result = { measures, elements };
  indexes.set(displayList, result);
  return result;
}

export function scorelintGeometry(
  displayList: DisplayList,
  score: Score,
  selectedScoreIndex: number,
  anchor: IssueAnchor,
): MarkerGeometry | null {
  const { measures, elements } = indexGeometry(displayList);
  const candidates = measures
    .get(anchor.measureIndex)
    ?.filter(
      (bound) =>
        anchor.partIndex === undefined || (bound.sourcePartIndices ?? [bound.partIndex]).includes(anchor.partIndex),
    );
  if (!candidates?.length) return null;
  if (anchor.elementId) {
    const bbox = elements.get(anchor.elementId);
    if (!bbox) return null;
    const { x, y, width, height } = bbox;
    const centerY = y + height / 2;
    const bounds = candidates
      .filter((bound) => x + width >= bound.x && x <= bound.x + bound.width)
      .toSorted(
        (left, right) => Math.abs(centerY - left.y - left.height / 2) - Math.abs(centerY - right.y - right.height / 2),
      )[0];
    return bounds ? { bounds, bbox } : null;
  }
  if (anchor.partIndex === undefined || anchor.staff === undefined) {
    const bounds = candidates.toSorted((left, right) => left.y - right.y)[0];
    return bounds ? { bounds } : null;
  }
  const partIndex = anchor.partIndex;
  const matches = candidates.filter((bound) => {
    if ((score.parts[partIndex]?.staves ?? 1) === 1) return anchor.staff === 1;
    const point = selectionPoint(displayList, bound, partIndex);
    return chordSelectionPoint(score, point, selectedScoreIndex, displayList).sourceStaff === anchor.staff;
  });
  return matches.length === 1 && matches[0] ? { bounds: matches[0] } : null;
}

export function selectionPoint(displayList: DisplayList, bounds: MeasureBounds, partIndex = bounds.partIndex) {
  return {
    partIndex,
    staffIndex: bounds.staffIndex,
    measureIndex: bounds.index,
    localStaffIndex: partLocalStaffIndex(displayList.measureBounds, partIndex, bounds.staffIndex),
    isExpansion: bounds.isExpansion,
  };
}

interface PaintBounds {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

export const SEVERITY_RANK = { error: 2, warning: 1, info: 0 } as const;

/** Score ink colours per severity; each clears 4.5:1 on white paper. */
export const SCORELINT_COLORS = { error: "#b91c1c", warning: "#a65b00", info: "#1755a6" } as const;

/** Alpha (hex suffix) of the tint laid over a flagged bar. */
const BAR_TINT_ALPHA = "1f"; // ~12%

const bySeverity = (left: IssueMarker, right: IssueMarker) =>
  SEVERITY_RANK[left.severity] - SEVERITY_RANK[right.severity];

function outside(box: BoundingBox | MeasureBounds, visible?: PaintBounds): boolean {
  return Boolean(
    visible &&
      (box.x > visible.maxX ||
        box.x + box.width < visible.minX ||
        box.y > visible.maxY ||
        box.y + box.height < visible.minY),
  );
}

/** Staves a bar-level finding covers: one staff, a part's staves, or the whole system for a global finding. */
function barBounds(displayList: DisplayList, anchor: IssueAnchor, geometry: MarkerGeometry): MeasureBounds[] {
  if (anchor.partIndex !== undefined && anchor.staff !== undefined) return [geometry.bounds];
  const all = indexGeometry(displayList).measures.get(anchor.measureIndex) ?? [];
  if (anchor.partIndex === undefined) {
    return all.filter((bound) => bound.systemIndex === geometry.bounds.systemIndex);
  }
  const partIndex = anchor.partIndex;
  return all.filter(
    (bound) =>
      bound.systemIndex === geometry.bounds.systemIndex &&
      (bound.sourcePartIndices ?? [bound.partIndex]).includes(partIndex),
  );
}

const isSelected = (elementId: string, selectedIds: ReadonlySet<string> | null | undefined) =>
  Boolean(
    selectedIds && [...selectedIds].some((id) => id === elementId || elementId.startsWith(`${id}/`)),
  );

/**
 * Highlights flagged notation the way the editor shows a selection: an
 * element finding re-inks the offending marks in its severity colour inside
 * the shared shape-conformal halo, and a bar-level finding tints the bar.
 * Worse severities paint last so they win where findings overlap. Selected
 * elements keep the selection highlight.
 */
export function paintScorelintHighlights(
  ctx: CanvasRenderingContext2D,
  displayList: DisplayList,
  score: Score,
  selectedScoreIndex: number,
  markers: readonly IssueMarker[],
  options: { version: number; selectedIds?: ReadonlySet<string> | null; visible?: PaintBounds },
): void {
  const { version, selectedIds, visible } = options;
  ctx.save();
  for (const { anchor, severity } of markers.toSorted(bySeverity)) {
    const geometry = scorelintGeometry(displayList, score, selectedScoreIndex, anchor);
    if (!geometry) continue;
    const color = SCORELINT_COLORS[severity];
    const { elementId } = anchor;
    if (elementId && geometry.bbox) {
      if (outside(geometry.bbox, visible) || isSelected(elementId, selectedIds)) continue;
      const commands = commandsForElement(displayList, elementId, version);
      if (commands) paintElementHighlight(ctx, commands, color);
      continue;
    }
    ctx.fillStyle = color + BAR_TINT_ALPHA;
    for (const bound of barBounds(displayList, anchor, geometry)) {
      if (!outside(bound, visible)) ctx.fillRect(bound.x, bound.y, bound.width, bound.height);
    }
  }
  ctx.restore();
}

/** Score-space rectangle in visual coordinates. */
export interface ScoreRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** Findings sharing one marker position, worst first. */
export interface MarkerPlacement {
  key: string;
  /** Marker point in visual score coordinates: above the flagged element, or at the bar's top-left. */
  x: number;
  y: number;
  /** Highlighted area whose hover reveals the marker: the flagged element or the tinted bars. */
  area: ScoreRect;
  markers: readonly IssueMarker[];
}

function union(left: ScoreRect, right: ScoreRect): ScoreRect {
  const x = Math.min(left.x, right.x);
  const y = Math.min(left.y, right.y);
  return {
    x,
    y,
    width: Math.max(left.x + left.width, right.x + right.width) - x,
    height: Math.max(left.y + left.height, right.y + right.height) - y,
  };
}

/**
 * Where each finding's marker sits for the active view mode. Findings at the
 * same point share one marker led by the worst severity.
 */
export function scorelintPlacements(
  displayList: DisplayList,
  score: Score,
  selectedScoreIndex: number,
  markers: readonly IssueMarker[],
  viewMode: WriteViewMode,
): MarkerPlacement[] {
  const project = measureProjection(displayList, viewMode);
  const placements = new Map<string, { x: number; y: number; area: ScoreRect; markers: IssueMarker[] }>();
  for (const marker of markers) {
    const geometry = scorelintGeometry(displayList, score, selectedScoreIndex, marker.anchor);
    if (!geometry) continue;
    const { bbox, bounds } = geometry;
    const { dx, dy } = project(bounds.y + bounds.height / 2, bounds.systemIndex);
    const engineArea =
      marker.anchor.elementId && bbox
        ? bbox
        : barBounds(displayList, marker.anchor, geometry).reduce<ScoreRect>(union, bounds);
    const area = { ...engineArea, x: engineArea.x + dx, y: engineArea.y + dy };
    const x = (bbox ? bbox.x + bbox.width / 2 : bounds.x + 4) + dx;
    const y = (bbox ? bbox.y : bounds.y) + dy;
    const key = `${Math.round(x)},${Math.round(y)}`;
    const placement = placements.get(key);
    if (placement) {
      placement.markers.push(marker);
      placement.area = union(placement.area, area);
    } else placements.set(key, { x, y, area, markers: [marker] });
  }
  return [...placements].map(([key, placement]) => ({
    key,
    ...placement,
    markers: placement.markers.toSorted((left, right) => bySeverity(right, left)),
  }));
}

/**
 * The placement whose highlight is under a visual score point. The most
 * specific (smallest) area wins, so a flagged note inside a flagged bar shows
 * the note's marker. `reach` extends each area upward to cover its marker.
 */
export function placementAt(
  placements: readonly MarkerPlacement[],
  point: { x: number; y: number },
  reach: number,
): MarkerPlacement | undefined {
  let best: MarkerPlacement | undefined;
  for (const placement of placements) {
    const { x, y, width, height } = placement.area;
    const top = Math.min(y, placement.y - reach);
    if (point.x < x || point.x > x + width || point.y < top || point.y > y + height) continue;
    if (!best || width * height < best.area.width * best.area.height) best = placement;
  }
  return best;
}