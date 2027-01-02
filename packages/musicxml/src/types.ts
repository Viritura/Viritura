// ─── MNX document output types (schema version 60) ──────────────────

import type {
  ChordSymbol,
  DynamicGroup,
  Fermata,
  Jump,
  NoteMarkings,
  Notehead,
  Part,
  Swing,
  TextContent,
  TextRunStyle,
} from "@viritura/core";

export interface MnxDocument {
  mnx: { version: number; support?: { useLyricExtenders?: boolean } };
  global: MnxGlobal;
  parts: MnxPart[];
  layouts?: MnxSystemLayout[];
  scores?: MnxScore[];
}

export interface MnxGlobal {
  measures: MnxGlobalMeasure[];
  lyrics?: MnxLyricsGlobal;
  /** Registry of named GM-MIDI sound entries, keyed by sound id. Referenced
   *  by `MnxKitComponent.sound` for percussion playback routing. */
  sounds?: Record<string, MnxSound>;
}

/** A GM MIDI sound entry (MNX `sound`). */
export interface MnxSound {
  name?: string;
  midiNumber?: number;
}

interface MnxLyricsGlobal {
  lineMetadata?: Record<string, { label?: string; lang?: string }>;
  lineOrder: string[];
}

export interface MnxGlobalMeasure {
  id?: string;
  number?: number;
  time?: { count: number; unit: number; display?: string };
  key?: { fifths: number; color?: string };
  barline?: { type: string };
  repeatStart?: Record<string, unknown>;
  repeatEnd?: { times?: number };
  ending?: MnxEnding;
  tempos?: MnxTempo[];
  segno?: { location: MnxRhythmicPosition; glyph?: string; color?: string };
  coda?: { location: MnxRhythmicPosition; glyph?: string; color?: string };
  fine?: { location: MnxRhythmicPosition };
  jump?: { type: Jump["type"]; location: MnxRhythmicPosition };
  _x?: {
    viritura: {
      chordSymbols?: ChordSymbol[];
      systemText?: MnxSystemText[];
      tempos?: MnxTempoInstruction[];
      [key: string]: unknown;
    };
  };
}

export interface MnxSystemText {
  id: string;
  text: TextContent;
  position: MnxRhythmicPosition;
  placement: "above";
  tempo?: { swing: Swing };
}

export interface MnxEnding {
  duration: number;
  numbers?: number[];
  open?: boolean;
  color?: string;
}

export interface MnxTempo {
  bpm: number;
  value: MnxDuration;
  location?: MnxRhythmicPosition;
  _x?: { viritura: Record<string, unknown> };
}

export interface MnxTempoInstruction {
  bpm?: number;
  value?: MnxDuration;
  location?: MnxRhythmicPosition;
  swing?: Swing;
  text?: TextContent;
  showText?: boolean;
  showMetronomeMark?: boolean;
}

export interface MnxRhythmicPosition {
  fraction: [number, number];
  graceIndex?: number;
}

export interface MnxPart {
  id: string;
  name?: string;
  shortName?: string;
  staves?: number;
  transposition?: MnxTransposition;
  /** Drum-kit components for unpitched percussion parts, keyed by component
   *  id. Present only when the part is percussion (events use `kitNotes`). */
  kit?: Record<string, MnxKitComponent>;
  measures: MnxPartMeasure[];
  _x?: { viritura: { chordSymbolVisibility?: Part["chordSymbolVisibility"]; [key: string]: unknown } };
}

/** A single drum/percussion instrument on a staff (MNX `kit-component`). */
export interface MnxKitComponent {
  staffPosition: number;
  sound?: string;
  name?: string;
  notehead?: Notehead;
}

/** A drum-hit "note" within an event (MNX `kit-note`): no pitch, references a
 *  kit-component on the part's kit. */
export interface MnxKitNote {
  kitComponent: string;
  staff?: number;
  ties?: MnxTie[];
}

export interface MnxTransposition {
  interval: { halfSteps: number; staffDistance: number };
  keyFifthsFlipAt?: number;
  prefersWrittenPitches?: boolean;
}

export interface MnxPartMeasure {
  clefs?: MnxPositionedClef[];
  dynamics?: MnxDynamic[];
  text?: MnxPositionedText[];
  sequences?: MnxSequence[];
  beams?: MnxBeam[];
  ottavas?: MnxOttava[];
  arpeggios?: MnxArpeggio[];
  nonArpeggios?: MnxNonArpeggio[];
  stringConfigs?: Array<{ config: MnxStringConfig }>;
  staffConfigs?: Array<{
    config: { lines?: number };
    position?: MnxRhythmicPosition;
    staff?: number;
  }>;
  _x?: { viritura: Record<string, unknown> };
}

interface MnxPositionedText {
  type: "expression";
  text: MnxFormattedTextChunk[];
  position: MnxRhythmicPosition;
  placement?: "above" | "below";
  staff?: number;
}

/** An MNX `formatted-text` chunk; Viritura inline formatting lives in `_x`. */
export type MnxFormattedTextChunk = ({ text: string; type?: "text" } | { type: "smufl"; glyphs: string[] }) & {
  _x?: { viritura: { style?: TextRunStyle; smuflStyle?: TextRunStyle } };
};

export interface MnxNonArpeggio {
  position: MnxRhythmicPosition;
  span: { start: string; end: string };
}

export interface MnxArpeggio extends MnxNonArpeggio {
  direction?: "up" | "down";
  arrow?: boolean;
}

export interface MnxPositionedClef {
  clef: MnxClef;
  position?: MnxRhythmicPosition;
  staff?: number;
}

export interface MnxClef {
  sign: string;
  staffPosition: number;
  octave?: number;
  glyph?: string;
  color?: string;
  hide?: boolean;
}

export type MnxDynamic = DynamicGroup;

export interface MnxOttava {
  value: number; // 1, -1, 2, -2, 3, -3
  position: MnxRhythmicPosition;
  end: { measure: string; position: MnxRhythmicPosition };
  staff?: number;
  voice?: string;
}

export interface MnxBeam {
  events: string[];
  beams?: MnxBeam[];
  direction?: "left" | "right" | "auto";
}

export interface MnxSequence {
  content: MnxSequenceContent[];
  fullMeasure?: {
    id?: string;
    visualDuration: MnxDuration;
    staffPosition?: number;
    fermata?: Fermata;
    _x?: { viritura: { caesura: NonNullable<MnxEventMarkings["caesura"]> } };
  };
  voice?: string;
  staff?: number;
  directionHint?: string;
}

export type MnxSequenceContent = MnxEvent | MnxGraceEvent | MnxTuplet | MnxSpace | MnxMultiNoteTremolo;

export interface MnxEvent {
  type?: undefined; // discriminator: events don't have type
  duration: MnxDuration;
  id?: string;
  notes?: MnxNote[];
  /** Drum-kit hits (MNX `kitNotes`) — present instead of `notes` on
   *  unpitched-percussion parts. */
  kitNotes?: MnxKitNote[];
  rest?: MnxRest;
  slurs?: MnxSlur[];
  markings?: MnxEventMarkings;
  /** Native MNX fermata (event-level since v15). */
  fermata?: Fermata;
  lyrics?: MnxEventLyrics;
  staff?: number;
  stemDirection?: string;
  _x?: { viritura: { glissandos?: MnxGlissando[]; [key: string]: unknown } };
}

export interface MnxGlissando {
  target: string;
  kind?: "glissando" | "portamento";
  style?: "straight" | "wavy";
  text?: string;
}

export interface MnxRest {
  staffPosition?: number;
}

export interface MnxGraceEvent {
  type: "grace";
  content: MnxEvent[];
  graceType?: string; // makeTime, stealFollowing, stealPrevious
  slash?: boolean;
  color?: string;
}

export interface MnxTuplet {
  type: "tuplet";
  inner: MnxNoteValueQuantity;
  outer: MnxNoteValueQuantity;
  content: MnxSequenceContent[];
  bracket?: string; // yes, no, auto
  showNumber?: string; // noNumber, inner, both
  showValue?: string;
  placement?: string;
  staff?: number;
  _x?: { viritura: { span: { id: string; type: "start" | "continue" | "stop" } } };
}

export interface MnxNoteValueQuantity {
  duration: MnxDuration;
  multiple: number;
}

/**
 * Multi-note (two-note) tremolo container. Wraps exactly the events that
 * alternate rapidly; `outer` is the total notated duration the tremolo
 * occupies (its metric footprint), while each content event keeps its own
 * written value. Mirrors MNX `type: "tremolo"`.
 */
export interface MnxMultiNoteTremolo {
  type: "tremolo";
  content: MnxEvent[];
  marks: number;
  outer: MnxNoteValueQuantity;
  individualDuration?: MnxDuration;
}

export interface MnxSpace {
  type: "space";
  duration: [number, number];
}

export interface MnxDuration {
  base: string;
  dots?: number;
}

export interface MnxSlur {
  target?: string;
  startNote?: string;
  endNote?: string;
  side?: string;
  lineType?: string;
}

export interface MnxEventMarkings {
  accent?: Record<string, unknown>;
  strongAccent?: { pointing?: string };
  softAccent?: Record<string, unknown>;
  staccato?: Record<string, unknown>;
  staccatissimo?: Record<string, unknown>;
  tenuto?: Record<string, unknown>;
  spiccato?: Record<string, unknown>;
  stress?: Record<string, unknown>;
  unstress?: Record<string, unknown>;
  breath?: Record<string, unknown>;
  tremolo?: { marks: number };
  /** Native MNX caesura (schema v36). `shape` defaults to "normal" and
   *  `marks` defaults to 2 when omitted. */
  caesura?: { shape?: "thick" | "short" | "curved"; marks?: 1 };
  // Vendor extensions for features not in MNX spec
  _x?: { viritura: Record<string, unknown> };
}

export interface MnxEventLyrics {
  lines?: Record<string, { text: string; type?: string; extender?: { show?: boolean; target?: string } }>;
}

export interface MnxNote {
  pitch?: MnxPitch;
  accidentalDisplay?: {
    show: boolean;
    force?: boolean;
    enclosure?: { symbol: "parentheses" | "brackets" };
  };
  id?: string;
  markings?: NoteMarkings;
  ties?: MnxTie[];
  staff?: number;
  /** Native MNX notehead (also consumed for the percussion kit-component map). */
  notehead?: Notehead;
  tab?: MnxNoteTab;
}

export interface MnxNoteTab {
  string: number;
  fret?: number;
}

export interface MnxStringConfig {
  strings: Array<{ pitch: MnxPitch }>;
}

export interface MnxTie {
  target?: string;
  targetType?: string;
  lv?: boolean;
}

export interface MnxPitch {
  step: string;
  octave: number;
  alter?: number;
}

// ─── Layout types ────────────────────────────────────────────────────

export interface MnxSystemLayout {
  id: string;
  content: MnxLayoutContent[];
}

export type MnxLayoutContent = MnxLayoutGroup | MnxLayoutStaff;

export interface MnxLayoutGroup {
  type: "group";
  content: MnxLayoutContent[];
  symbol?: string;
  barlineStyle?: string;
  label?: string;
}

export interface MnxLayoutStaff {
  type: "staff";
  sources: { part: string; staff?: number; labelRef?: { ref?: "auto" | "name" | "shortName"; target?: string } }[];
  label?: string;
  labelRef?: { ref?: "auto" | "name" | "shortName"; target?: string };
}

export interface MnxScore {
  name: string;
  layout?: string;
  /** When true, transposing parts render written (transposed) pitch rather
   *  than concert pitch — used for individual player parts. */
  useWritten?: boolean;
  /** Consolidated rests for individual player parts: runs of consecutive
   *  empty measures collapsed into a single multimeasure rest. `start` is the
   *  global measure id where the run begins; `duration` is the measure count. */
  multimeasureRests?: { start: string; duration: number }[];
  pages?: { systems: { measure: string; layout?: string }[] }[];
}

// ─── Internal types ──────────────────────────────────────────────────

export interface PartInfo {
  id: string;
  name: string;
  abbreviation: string;
  staves: number;
  nameVisible?: boolean;
  abbreviationVisible?: boolean;
  /** MusicXML `<instrument-sound>` standard-sound id, preserved as the vendor
   *  instrument identity and used to route unpitched percussion to GM drums. */
  instrumentSound?: string;
}

export interface GroupInfo {
  symbol: string;
  name: string | null;
  barline: string;
  startIndex: number;
  endIndex: number;
}
