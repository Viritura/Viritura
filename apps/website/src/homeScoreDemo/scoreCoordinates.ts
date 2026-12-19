import type { DisplayList, Engine, MeasureGeometry } from "@viritura/score-engine";
import {
  PARTS,
  STAVES,
  STEPS_PER_BEAT,
  clampPitch,
  measureSteps,
  type DemoDuration,
  type DemoNoteSelection,
  type DemoScore,
} from "./condensingScore";

export interface ScorePoint {
  readonly x: number;
  readonly y: number;
}

export function measureGrid(
  engine: Engine,
  displayList: DisplayList,
  measures: readonly MeasureGeometry[],
  condensed: MeasureGeometry,
  score: DemoScore,
): number[] {
  const beatX = (bounds: MeasureGeometry, step: number) =>
    engine.positionToCanvas(displayList, {
      measureIndex: bounds.index,
      beat: step / STEPS_PER_BEAT,
      partId: bounds.partId,
    })?.x;

  // Use onsets from every part: an onset in one part may fall between
  // another part's beat anchors on a shared condensed staff.
  const length = measureSteps(condensed.index);
  const anchors = new Map([
    [0, beatX(condensed, 0) ?? condensed.contentX],
    [length, condensed.x + condensed.width],
  ]);
  for (const { key } of PARTS) {
    const staffIndex = STAVES.findIndex(({ parts }) => parts.length === 1 && parts[0] === key);
    const source = measures.find((m) => m.index === condensed.index && m.staffIndex === staffIndex);
    if (!source) continue;
    for (const note of score[key]) {
      if (note.measure !== condensed.index) continue;
      const x = beatX(source, note.step);
      if (x !== undefined) anchors.set(note.step, x);
    }
  }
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
  for (let i = duration.steps; i < grid.length; i += duration.steps) {
    if (Math.abs(grid[i]! - x) <= Math.abs(grid[step]! - x)) step = i;
  }
  return step;
}

export function noteNearPoint(
  bounds: MeasureGeometry,
  grid: readonly number[],
  notes: readonly DemoNoteSelection[],
  point: ScorePoint,
): DemoNoteSelection | undefined {
  const staffSpace = bounds.height / 4;
  let closest: DemoNoteSelection | undefined;
  let bestDistance = 1;
  for (const candidate of notes) {
    const { step, pitch } = candidate.note;
    const halfWidth = noteheadWidth(bounds) / 2;
    const x = (point.x - grid[step]! - halfWidth) / (halfWidth + staffSpace * 0.35);
    const y = (point.y - pitchY(bounds, pitch)) / (staffSpace * 0.52);
    const distance = x * x + y * y;
    if (distance < bestDistance) {
      bestDistance = distance;
      closest = candidate;
    }
  }
  return closest;
}
