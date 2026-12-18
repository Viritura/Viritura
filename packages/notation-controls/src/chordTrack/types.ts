import type { ChordSymbol, RhythmicPosition } from "@viritura/core";

export interface TimedChord {
  measureIndex: number;
  symbol: ChordSymbol;
  elementId?: string;
}

export interface TrackPoint {
  measureIndex: number;
  beat: number;
  /** Horizontal position in engine score coordinates, not viewport CSS pixels. */
  x: number;
  position?: RhythmicPosition;
}

/** One staff of one laid-out measure, in engine score coordinates. */
export interface ChordTrackMeasure {
  index: number;
  systemIndex?: number;
  /** Left barline. */
  x: number;
  /** Top staff line. */
  y: number;
  width: number;
  /** Staff height (four staff spaces). */
  height: number;
  /** Clef, key and time signature width; rhythmic content starts at `x + prefixWidth`. */
  prefixWidth: number;
  totalBeats: number;
  /** Unsmoothed `[beat, x]` note onsets used by the layout. */
  beatAnchors: [number, number][];
  ghostStaff?: boolean;
  isExpansion?: boolean;
  isHidden?: boolean;
}

/** Engine layout of the score the track annotates; the editor's display list satisfies it. */
export interface ChordTrackLayout {
  width: number;
  measureBounds?: readonly ChordTrackMeasure[];
}

/** Horizon paper rectangle around the music, in engine score coordinates. */
export interface ChordTrackPaper {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface ChordTrackViewport {
  zoom: number;
  scrollX: number;
  scrollY: number;
}

export interface ChordTrackPlayhead {
  measureIndex: number;
  beat: number;
}

export interface TrackSystem {
  id: number;
  measures: ChordTrackMeasure[];
  sourceTop: number;
  musicHeight: number;
  width: number;
}

export interface ChordDragPreview {
  source: TimedChord;
  target: TrackPoint | null;
  valid: boolean;
  fineGrid: boolean;
}

export type ChordTrackGrid = "quarter" | "eighth" | "sixteenth";
export type ChordTrackPosition = "above" | "below";
