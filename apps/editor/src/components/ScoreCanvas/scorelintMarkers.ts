import type { Score } from "@viritura/core";
import type { BoundingBox, DisplayList, MeasureBounds } from "@viritura/renderer";
import type { IssueAnchor, IssueMarker } from "../../scorelint";
import { chordSelectionPoint } from "./elementSelection";
import { partLocalStaffIndex } from "./hitTesting";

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

const markerStyle = {
  error: { rank: 2, color: "#b91c1c" },
  warning: { rank: 1, color: "#a65b00" },
  info: { rank: 0, color: "#1755a6" },
};

export function paintScorelintMarkers(
  ctx: CanvasRenderingContext2D,
  displayList: DisplayList,
  score: Score,
  selectedScoreIndex: number,
  markers: readonly IssueMarker[],
  visible?: PaintBounds,
): void {
  const points = new Map<string, { x: number; y: number; style: (typeof markerStyle)[keyof typeof markerStyle] }>();
  for (const { anchor, severity } of markers) {
    const geometry = scorelintGeometry(displayList, score, selectedScoreIndex, anchor);
    if (!geometry) continue;
    const { bbox, bounds } = geometry;
    const x = bbox ? bbox.x + bbox.width / 2 : bounds.x + 7;
    const y = (bbox ? bbox.y : bounds.y) - 6;
    if (visible && (x < visible.minX || x > visible.maxX || y < visible.minY || y > visible.maxY)) continue;
    const key = `${x},${y}`;
    const style = markerStyle[severity];
    if ((points.get(key)?.style.rank ?? -1) < style.rank) points.set(key, { x, y, style });
  }
  ctx.save();
  for (const { x, y, style } of points.values()) {
    ctx.fillStyle = style.color;
    ctx.beginPath();
    ctx.moveTo(x - 5, y - 5);
    ctx.lineTo(x + 5, y - 5);
    ctx.lineTo(x, y + 2);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = "#fff";
    ctx.lineWidth = 1;
    ctx.stroke();
  }
  ctx.restore();
}
