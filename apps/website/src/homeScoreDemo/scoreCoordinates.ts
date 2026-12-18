import type { DisplayList, Engine, MeasureGeometry } from "@viritura/score-engine";
import {
  MIDDLE_LINE_PITCH,
  STEPS_PER_BEAT,
  STEPS_PER_MEASURE,
  clampPitch,
  type DemoDuration,
  type DemoNote,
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

  // Use onsets from both parts: an onset in flute 2 may fall between
  // the first voice's beat anchors in the condensed staff.
  const anchors = new Map([
    [0, beatX(condensed, 0) ?? condensed.contentX],
    [STEPS_PER_MEASURE, condensed.x + condensed.width],
  ]);
  for (const [index, notes] of [score.flute1, score.flute2].entries()) {
    const source = measures.find((m) => m.index === condensed.index && m.staffIndex === index + 1);
    if (!source) continue;
    for (const note of notes) {
      if (note.measure !== condensed.index) continue;
      const x = beatX(source, note.step);
      if (x !== undefined) anchors.set(note.step, x);
    }
  }
  const ordered = [...anchors.entries()].sort(([a], [b]) => a - b);
  return Array.from({ length: STEPS_PER_MEASURE }, (_, step) => {
    const right = ordered.findIndex(([onset]) => onset > step);
    const [start, x1] = ordered[right - 1]!;
    const [end, x2] = ordered[right]!;
    return x1 + ((step - start) / (end - start)) * (x2 - x1);
  });
}

export function pitchY({ y, height }: MeasureGeometry, pitch: number): number {
  return y + height / 2 - (pitch - MIDDLE_LINE_PITCH) * (height / 8);
}

export function pitchAtY(bounds: MeasureGeometry, y: number): number {
  return clampPitch(MIDDLE_LINE_PITCH + Math.round((pitchY(bounds, MIDDLE_LINE_PITCH) - y) / (bounds.height / 8)));
}

export function noteheadWidth(bounds: MeasureGeometry, note: DemoNote): number {
  // SMuFL notehead widths in staff spaces. Beat anchors mark the left edge.
  return (bounds.height / 4) * (note.duration.base === "whole" ? 1.66 : 1.18);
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
    const halfWidth = noteheadWidth(bounds, candidate.note) / 2;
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
