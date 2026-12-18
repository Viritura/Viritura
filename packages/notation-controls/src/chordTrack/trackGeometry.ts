import { compareChordSymbolPositions } from "@viritura/core";
import type { ChordTrackLayout, ChordTrackMeasure, TimedChord, TrackPoint, TrackSystem } from "./types";

export const LANE_HEIGHT = 50;
export const LANE_ENTRY_TOP = 19;
export const LANE_ENTRY_BASELINE = 40;
const MUSIC_PADDING = 60;

export function buildTrackSystems(layout: ChordTrackLayout): TrackSystem[] {
  const groups = new Map<number, ChordTrackMeasure[]>();
  for (const bounds of layout.measureBounds ?? []) {
    if (bounds.ghostStaff || bounds.isExpansion || bounds.isHidden) continue;
    const id = bounds.systemIndex ?? 0;
    const group = groups.get(id) ?? [];
    group.push(bounds);
    groups.set(id, group);
  }
  return [...groups]
    .sort(([a], [b]) => a - b)
    .map(([id, bounds]) => {
      const byMeasure = new Map<number, ChordTrackMeasure[]>();
      let sourceTop = Infinity;
      let sourceBottom = -Infinity;
      for (const bound of bounds) {
        const staffs = byMeasure.get(bound.index);
        if (staffs) staffs.push(bound);
        else byMeasure.set(bound.index, [bound]);
        sourceTop = Math.min(sourceTop, bound.y);
        sourceBottom = Math.max(sourceBottom, bound.y + bound.height);
      }
      sourceTop -= MUSIC_PADDING;
      sourceBottom += MUSIC_PADDING;
      return {
        id,
        measures: [...byMeasure.values()].map(mergeBeatAnchors).sort((a, b) => a.index - b.index),
        sourceTop,
        musicHeight: sourceBottom - sourceTop,
        width: layout.width,
      };
    });
}

/** A silent upper staff must not discard rhythmic columns supplied by lower staffs. */
function mergeBeatAnchors(staffs: ChordTrackMeasure[]): ChordTrackMeasure {
  const first = staffs[0]!;
  const rhythmic = staffs.filter((bound) => bound.totalBeats > 0);
  const base = rhythmic[0];
  if (!base) return first;
  const { totalBeats } = base;
  if (rhythmic.length === 1) return base === first ? first : { ...first, totalBeats, beatAnchors: base.beatAnchors };
  const anchors: [number, number][] = [];
  for (const bound of rhythmic) {
    const scale = bound.totalBeats === totalBeats ? 1 : totalBeats / bound.totalBeats;
    for (const [beat, x] of bound.beatAnchors) anchors.push([beat * scale, x]);
  }
  anchors.sort(([a], [b]) => a - b);
  const beatAnchors: [number, number][] = [];
  for (const [beat, x] of anchors) {
    const last = beatAnchors[beatAnchors.length - 1];
    if (last && Math.abs(beat - last[0]) < 1e-9) last[1] = Math.min(last[1], x);
    else beatAnchors.push([beat, x]);
  }
  return { ...first, totalBeats, beatAnchors };
}

/** Unsmoothened anchors: insertion positions must not inherit playhead barline smoothing. */
export function trackBeatToX(bounds: ChordTrackMeasure, beat: number): number {
  const anchors = bounds.beatAnchors;
  if (anchors.length === 0) {
    if (bounds.totalBeats <= 0) return bounds.x + bounds.prefixWidth;
    return bounds.x + bounds.prefixWidth + (beat / bounds.totalBeats) * (bounds.width - bounds.prefixWidth);
  }
  const first = anchors[0]!;
  if (beat <= first[0]) return first[1];
  for (let i = 1; i < anchors.length; i++) {
    const previous = anchors[i - 1]!;
    const next = anchors[i]!;
    if (beat <= next[0]) {
      const span = next[0] - previous[0];
      return span === 0 ? next[1] : previous[1] + ((beat - previous[0]) / span) * (next[1] - previous[1]);
    }
  }
  return anchors[anchors.length - 1]![1];
}

export function buildTrackPoints(system: TrackSystem, step: number, chords: readonly TimedChord[] = []): TrackPoint[] {
  return system.measures.flatMap((measure) => {
    const beats = new Set<number>();
    for (let beat = 0; beat < measure.totalBeats - 1e-9; beat += step) {
      beats.add(beat);
    }
    for (const chord of chords) {
      if (chord.measureIndex !== measure.index) continue;
      if (chord.symbol.position.graceIndex !== undefined) continue;
      const beat = (chord.symbol.position.fraction[0] / chord.symbol.position.fraction[1]) * 4;
      if (beat >= 0 && beat < measure.totalBeats) beats.add(beat);
    }
    return [...beats]
      .sort((a, b) => a - b)
      .map((beat) => ({
        measureIndex: measure.index,
        beat,
        x: trackBeatToX(measure, beat),
      }));
  });
}

export function sameTrackPoint(a: TrackPoint | null, b: TrackPoint | null): boolean {
  return (
    a !== null &&
    b !== null &&
    a.measureIndex === b.measureIndex &&
    Math.abs(a.beat - b.beat) < 1e-9 &&
    a.position?.graceIndex === b.position?.graceIndex
  );
}

export function trackPositionEqual(a: TrackPoint, b: TrackPoint): boolean {
  if (a.measureIndex !== b.measureIndex) return false;
  if (a.position && b.position) return compareChordSymbolPositions(a.position, b.position) === 0;
  return Math.abs(a.beat - b.beat) < 1e-9 && a.position?.graceIndex === b.position?.graceIndex;
}

export function pointChord(chords: readonly TimedChord[], point: TrackPoint) {
  return chords.find(
    (chord) =>
      chord.measureIndex === point.measureIndex &&
      (point.position
        ? compareChordSymbolPositions(chord.symbol.position, point.position) === 0
        : chord.symbol.position.graceIndex === undefined &&
          Math.abs((chord.symbol.position.fraction[0] / chord.symbol.position.fraction[1]) * 4 - point.beat) < 1e-9),
  );
}

export function positionTrackChords(system: TrackSystem, chords: readonly TimedChord[]) {
  const measures = new Map(system.measures.map((measure) => [measure.index, measure]));
  const positioned = chords
    .flatMap((chord) => {
      const measure = measures.get(chord.measureIndex);
      if (!measure) return [];
      const beat = (chord.symbol.position.fraction[0] / chord.symbol.position.fraction[1]) * 4;
      return [
        {
          chord,
          point: {
            measureIndex: chord.measureIndex,
            beat,
            x: trackBeatToX(measure, beat),
            position: chord.symbol.position,
          },
        },
      ];
    })
    .sort((a, b) => a.point.x - b.point.x);
  const last = system.measures[system.measures.length - 1]!;
  return positioned.map((entry, index) => ({
    ...entry,
    width: Math.max(12, (positioned[index + 1]?.point.x ?? last.x + last.width) - entry.point.x - 6),
  }));
}
