import type { MeasureGeometry } from "@viritura/score-engine";
import {
  RULER_STEP,
  STAVES,
  STEPS_PER_BEAT,
  clampPitch,
  measureSteps,
  type DemoDuration,
  type DemoNoteSelection,
} from "./condensingScore";

export interface ScorePoint {
  readonly x: number;
  readonly y: number;
}

interface NoteHit {
  readonly selection: DemoNoteSelection;
  readonly headOffset: number;
}

export function measureGrid(measures: readonly MeasureGeometry[], bounds: MeasureGeometry): number[] {
  // Part IDs repeat on the condensed and player staves. Use the actual staff
  // anchors rather than a part lookup, which always picks its topmost staff.
  const length = measureSteps(bounds.index);
  const anchors = new Map<number, number>();
  for (const staff of [bounds, ...measures]) {
    if (staff.index !== bounds.index) continue;
    for (const [beat, x] of staff.beatAnchors) {
      const step = Math.round(beat * STEPS_PER_BEAT);
      if (step < length && !anchors.has(step)) anchors.set(step, x);
    }
  }
  if (!anchors.has(0)) anchors.set(0, bounds.contentX);
  anchors.set(length, bounds.x + bounds.width);
  const ordered = [...anchors.entries()].sort(([a], [b]) => a - b);
  return Array.from({ length }, (_, step) => {
    const right = ordered.findIndex(([onset]) => onset > step);
    const [start, x1] = ordered[right - 1]!;
    const [end, x2] = ordered[right]!;
    return x1 + ((step - start) / (end - start)) * (x2 - x1);
  });
}

export function middleLinePitch({ staffIndex }: MeasureGeometry): number {
  return STAVES[staffIndex]!.clef.middleLine;
}

export function pitchY(bounds: MeasureGeometry, pitch: number): number {
  return bounds.y + bounds.height / 2 - (pitch - middleLinePitch(bounds)) * (bounds.height / 8);
}

export function pitchAtY(bounds: MeasureGeometry, y: number): number {
  const middle = middleLinePitch(bounds);
  return clampPitch(bounds.staffIndex, middle + Math.round((pitchY(bounds, middle) - y) / (bounds.height / 8)));
}

export function noteheadWidth(bounds: MeasureGeometry): number {
  // SMuFL black and half notehead width in staff spaces. Beat anchors mark the left edge.
  return (bounds.height / 4) * 1.18;
}

export function stepAtX(grid: readonly number[], x: number, duration: DemoDuration): number {
  let step = 0;
  for (let i = RULER_STEP; i + duration.steps <= grid.length; i += RULER_STEP) {
    if (Math.abs(grid[i]! - x) < Math.abs(grid[step]! - x)) step = i;
  }
  return step;
}

export function notesNearPoint(
  bounds: MeasureGeometry,
  grid: readonly number[],
  notes: readonly DemoNoteSelection[],
  point: ScorePoint,
): NoteHit[] {
  const staffSpace = bounds.height / 4;
  const headWidth = noteheadWidth(bounds);
  return notes
    .flatMap((selection) => {
      const { step, pitch } = selection.note;
      const halfWidth = headWidth / 2;
      const y = (point.y - pitchY(bounds, pitch)) / (staffSpace * 0.52);
      if (Math.abs(y) > 1) return [];
      const fromAnchor = point.x - grid[step]! - halfWidth;
      // Seconds can engrave a head one width to either side of the rhythmic anchor.
      // Include that position only at onsets where there are colliding pitches.
      const canDisplace = notes.some(({ note }) => note.step === step && Math.abs(note.pitch - pitch) === 1);
      const headOffset = canDisplace && Math.abs(fromAnchor) > halfWidth ? Math.sign(fromAnchor) * headWidth : 0;
      const x = (fromAnchor - headOffset) / (halfWidth + staffSpace * 0.35);
      const distance = x * x + y * y;
      return distance <= 1 ? [{ selection, headOffset, distance }] : [];
    })
    .sort((a, b) => a.distance - b.distance)
    .map(({ selection, headOffset }) => ({ selection, headOffset }));
}
