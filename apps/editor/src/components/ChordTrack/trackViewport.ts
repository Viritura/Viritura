import type { DisplayList } from "@viritura/renderer";
import { LANE_HEIGHT } from "./trackGeometry";
import type { TrackSystem } from "./types";

/** Base dimensions at a 12px spatium; staff size and canvas zoom scale the lane together. */
export const CHORD_TRACK_GAP = 12;
export const CHORD_TRACK_INSET = LANE_HEIGHT + CHORD_TRACK_GAP + 20;
const MIN_LANE_ZOOM = 0.75;
export const MIN_CHORD_TRACK_INSET_PX = CHORD_TRACK_INSET * MIN_LANE_ZOOM;

/** Screen X where the lane begins: just before the first bar line, held at the viewport edge once scrolled past. */
export function trackLaneLeft(firstBarX: number, scale: number, leftInset = 0): number {
  return Math.max(firstBarX - 8 * scale, leftInset);
}

export function trackBottomInset(bottom: number, sticky: boolean, overlay = 0): number {
  if (!sticky || overlay <= 0) return bottom;
  return Math.max(12, bottom - overlay);
}

export function trackLaneY(
  naturalY: number,
  laneHeight: number,
  viewportHeight: number,
  sticky: boolean,
  top = 0,
  bottom = 0,
): number {
  if (!sticky || viewportHeight <= 0) return naturalY;
  return Math.max(top, Math.min(naturalY, Math.max(top, viewportHeight - bottom - laneHeight)));
}

export function chordTrackScale(displayList: DisplayList): number {
  const staff = displayList.measureBounds?.find(
    (measure) => !measure.ghostStaff && !measure.isExpansion && !measure.isHidden,
  );
  return staff ? staff.height / 48 : 1;
}

export function chordTrackPaintScale(staffScale: number, zoom: number): number {
  return Math.max(staffScale, MIN_LANE_ZOOM / zoom);
}

export function scaleTrackSystem(system: TrackSystem, scale: number): TrackSystem {
  return {
    ...system,
    measures: system.measures.map((measure) => ({
      ...measure,
      x: measure.x * scale,
      width: measure.width * scale,
      prefixWidth: measure.prefixWidth * scale,
      beatAnchors: measure.beatAnchors.map(([beat, anchorX]) => [beat, anchorX * scale]),
    })),
    width: system.width * scale,
  };
}
