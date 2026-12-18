import type { NoteValueBase } from "../enums";
import type { Caesura as RawCaesura } from "../raw/raw";
import type {
  RhythmicPosition as RawRhythmicPosition,
  MeasureRhythmicPosition as RawMeasureRhythmicPosition,
  Beam as RawBeam,
  BeamHookDirection as RawBeamHookDirection,
  DynamicValue as RawDynamicValue,
  DynamicPrefix as RawDynamicPrefix,
  DynamicSuffix as RawDynamicSuffix,
  Ending as RawEnding,
  PositionedStaffConfig as RawPositionedStaffConfig,
  PositionedStringConfig as RawPositionedStringConfig,
  StaffConfig as RawStaffConfig,
  MultiStaffPlacement as RawMultiStaffPlacement,
  RelativeDynamicValue as RawRelativeDynamicValue,
  WedgeType as RawWedgeType,
} from "../raw";
import type { PositionedClef } from "./clef";
import { getEventNoteheads, type Caesura, type NoteEvent, type Sequence } from "./event";
import type { KeySignature } from "./key";
import type { GroupingDisplay, TimeSignature } from "./time";
import type { StaffMeterChange } from "./staffMeter";
import type { InstrumentChange } from "./instrumentChange";
import type { Barline } from "./barline";
import type { Narrow, WithVendor } from "./_derive";
import type { TextContent } from "./text";
import type { StaffTextFramePresentation, TextFramePagePosition } from "./textFrame";

// ═══════════════════════════════════════════
// Rhythmic position
// ═══════════════════════════════════════════

/** Rhythmic position within a measure (as a fraction).
 *  Derived from MNX raw `rhythmic-position`, narrowing `fraction` from
 *  `number[]` to the well-formed `[numerator, denominator]` tuple the
 *  rest of the codebase expects. */
export type RhythmicPosition = Narrow<RawRhythmicPosition, { fraction: [number, number] }>;

/** Native MNX tuning, with strings ordered from top to bottom. */
export type PositionedStringConfig = Narrow<RawPositionedStringConfig, { position?: RhythmicPosition }>;

/** Measure-qualified rhythmic position (MNX `measure-rhythmic-position`).
 *  Derived from MNX raw, narrowing the nested fraction. */
export type MeasureRhythmicPosition = Narrow<RawMeasureRhythmicPosition, { position: RhythmicPosition }>;

// ═══════════════════════════════════════════
// Beam definitions
// ═══════════════════════════════════════════

/** Direction of a beam hook (beamlet). Derived from MNX raw. */
export type BeamHookDirection = RawBeamHookDirection;

/** A beam group connecting two or more events (MNX beam object).
 *  Derived from MNX raw `beam`, with `beams` recursively narrowed so the
 *  type alias is self-referential rather than carrying the openapi indirection. */
export type Beam = Narrow<RawBeam, { beams?: Beam[] }>;

// ═══════════════════════════════════════════
// Repeat / Ending
// ═══════════════════════════════════════════

/** Repeat-start marker on a global measure (MNX repeatStart). */
export interface RepeatStart {
  times?: number;
}

/** Repeat-end marker on a global measure (MNX repeatEnd). */
export interface RepeatEnd {
  times?: number;
}

/** Volta bracket / alternate ending (MNX "ending").
 *  Derived from MNX raw, narrowing `numbers` to required (MNX spec
 *  marks it optional, but every consumer in the codebase treats voltas
 *  as having at least one pass number). */
export type Ending = Narrow<RawEnding, { numbers: number[] }>;

// ═══════════════════════════════════════════
// Direction types (tempo, dynamics, ottava, jumps)
// ═══════════════════════════════════════════

/** Note value for tempo markings (MNX note-value with base and optional dots). */
export interface TempoNoteValue {
  base: NoteValueBase;
  dots?: number;
}

/** An explicit groove instruction. Omission on a tempo means inherit. */
export type Swing = { mode: "straight" } | { mode: "swing"; subdivision: "eighth" | "16th"; ratio: [number, number] };

/** Shared presentation of metronomic and swing-only tempo markings. */
export interface TempoPresentation {
  /** Clicks per meter beat, or denominator divisions with clickGrouping. 0 silences clicks without changing timing. */
  clickSubdivision?: 0 | 1 | 2 | 3 | 4 | 5;
  /** Whole-bar pulse lengths in denominator/subdivision units; requires an explicit positive clickSubdivision. */
  clickGrouping?: number[];
  location?: RhythmicPosition;
  /** Optional text label (e.g. "Allegro"). Viritura extension (_x.viritura.text). */
  text?: TextContent;
  /** Whether to show the metronome mark (♩ = 120). Defaults to true. Viritura extension. */
  showMetronomeMark?: boolean;
  /** Whether to show the text label. Defaults to true. Viritura extension. */
  showText?: boolean;
  /** Manual [dx, dy] offset in spatia (sp); +x right, +y up. Viritura extension. */
  manualOffset?: [number, number];
  /** Whether automatic collision avoidance may re-flow this marking. Unset/true
   *  = re-flow (default); false = pinned. Viritura extension. */
  avoidCollisions?: boolean;
}

export interface MetronomicTempo extends TempoPresentation {
  bpm: number;
  value: TempoNoteValue;
  swing?: Swing;
}

/** BPM-free instructions never reset the metronome or interrupt a tempo ramp. */
export interface SwingOnlyTempo extends TempoPresentation {
  bpm?: never;
  value?: never;
  swing: Swing;
}

/** Instruction variants share presentation, not fabricated metronome values. */
export interface TextOnlyTempo extends TempoPresentation {
  bpm?: never;
  value?: never;
  swing?: never;
  text: TextContent;
}

export type Tempo = MetronomicTempo | SwingOnlyTempo | TextOnlyTempo;

/** Standard MNX dynamic-group discriminator. */
export type DynamicGroupType = "immediate" | "gradual" | "relative" | "accent";

/** Standard absolute dynamic values. */
export type DynamicValue = RawDynamicValue;

/** Structural prefix letter of an accent dynamic (`s`, `r`, or none). */
export type DynamicPrefix = RawDynamicPrefix;

/** Structural suffix letter of an accent dynamic (`z` or none). */
export type DynamicSuffix = RawDynamicSuffix;

/** Standard relative dynamic direction. */
export type RelativeDynamicValue = RawRelativeDynamicValue;

/** Standard gradual dynamic wedge direction. */
export type WedgeType = RawWedgeType;

/** Dynamic placement with support for the inter-staff gap. */
export type MultiStaffPlacement = RawMultiStaffPlacement;

/** Fields shared by all standard MNX dynamic groups. */
export interface DynamicGroupBase {
  /** Stable UUID-v7 identity used by editing, CRDT, and selection. */
  id: string;
  type: DynamicGroupType;
  position: RhythmicPosition;
  value?: DynamicValue;
  /** Accent-only: level that persists after the attack (the `p` of `fp`). */
  residualValue?: DynamicValue;
  /** Accent-only structural prefix. Absent means the `s` of `sfz`. */
  accentPrefix?: DynamicPrefix;
  /** Accent-only structural suffix. Absent means the `z` of `sfz`. */
  accentSuffix?: DynamicSuffix;
  end?: MeasureRhythmicPosition;
  glyphs?: string[];
  placement?: MultiStaffPlacement;
  prefix?: string;
  relativeValue?: RelativeDynamicValue;
  staff?: number;
  /** Gradual-only: staff on which a diagonal cross-staff hairpin ends. */
  staffEnd?: number;
  suffix?: string;
  /** Id of the preceding group this one continues, so both engrave at one
   *  shared vertical position. */
  visuallyContinues?: string;
  voice?: string;
  wedgeType?: WedgeType;
  /** Manual [dx, dy] offset in spatia (sp); +x right, +y up. Viritura extension. */
  manualOffset?: [number, number];
  /** Whether automatic collision avoidance may re-flow this group. Unset/true
   *  = re-flow (default); false = pinned. Viritura extension. */
  avoidCollisions?: boolean;
}

/** An absolute, persistent dynamic level. */
export type ImmediateDynamicGroup = DynamicGroupBase & {
  type: "immediate";
  value: DynamicValue;
};

/** A crescendo or diminuendo span. */
export type GradualDynamicGroup = DynamicGroupBase & {
  type: "gradual";
  end: MeasureRhythmicPosition;
  wedgeType: WedgeType;
};

/** A persistent relative level change. */
export type RelativeDynamicGroup = DynamicGroupBase & {
  type: "relative";
  relativeValue: RelativeDynamicValue;
};

/** A temporary onset emphasis. */
export type AccentDynamicGroup = DynamicGroupBase & {
  type: "accent";
  value: DynamicValue;
};

/** A standard MNX dynamic group. */
export type DynamicGroup = ImmediateDynamicGroup | GradualDynamicGroup | RelativeDynamicGroup | AccentDynamicGroup;

/** An ottava marking (8va, 15ma, etc.) spanning from a position to an end position. */
export interface Ottava {
  position: RhythmicPosition;
  end: MeasureRhythmicPosition;
  value: number;
  /** Vertical placement (MNX `placement`, above/below/auto). */
  placement?: import("./event").Placement;
  staff?: number;
  voice?: string;
}

/** Piano pedal type. */
export type PedalType = "sustain" | "sostenuto" | "una-corda";

/** Piano pedal line style. */
export type PedalLineStyle = "text" | "bracket";

/** A piano pedal marking spanning from a position to an end position. */
export interface Pedal {
  type: PedalType;
  position: RhythmicPosition;
  end: MeasureRhythmicPosition;
  style?: PedalLineStyle;
  staff?: number;
  voice?: string;
}

/** Placement of a text expression (above or below the staff). */
export type ExpressionPlacement = "below" | "above" | "auto";

/** Content, presentation and music-relative geometry shared by staff and system text. */
export interface MusicText {
  /** Inline text and optional SMuFL glyph runs. */
  text: TextContent;
  /** Rhythmic position within the measure */
  position: RhythmicPosition;
  /** Placement relative to the staff or the gap within a multi-staff part. */
  placement?: MultiStaffPlacement;
  /** Manual [dx, dy] offset in spatia (sp), applied after automatic placement.
   *  Positive dx = right, positive dy = up. */
  manualOffset?: [number, number];
  /** Whether automatic collision avoidance may re-flow this expression outward
   *  to clear other directions. Unset/true = re-flow (default). false = pinned:
   *  stays exactly where placed; others flow around it. */
  avoidCollisions?: boolean;
  /** Optional block presentation; attachment and staff-relative offsets stay unchanged. */
  frame?: StaffTextFramePresentation;
}

/** A part-owned direction at a rhythmic position, optionally associated with one staff. */
export interface TextExpression extends MusicText {
  /** MNX positioned-text type. Omitted on editor-authored legacy instances. */
  type?: "general" | "expression";
  id?: string;
  /** Optional staff number */
  staff?: number;
  /** Optional voice name */
  voice?: string;
  /** Page-only geometry retained when switching a free text frame to staff positioning. */
  pagePosition?: TextFramePagePosition;
}

/** One globally owned instruction, displayed once on each score/part view's visible system. */
export interface SystemText extends MusicText {
  id: string;
  /** System text remains attached to the top or bottom system boundary. */
  placement?: ExpressionPlacement;
  /** Optional playback semantics; omission leaves the current tempo and swing unchanged. */
  tempo?: SystemTempo;
  showText?: boolean;
}

/** Playback properties of a music-anchored system instruction, never a page frame. */
export type SystemTempo = Pick<TempoPresentation, "clickSubdivision" | "clickGrouping"> &
  (
    | {
        bpm: number;
        value: TempoNoteValue;
        swing?: Swing;
        showMetronomeMark?: boolean;
      }
    | {
        bpm?: never;
        value?: never;
        swing: Swing;
        showMetronomeMark?: never;
      }
    | {
        bpm?: never;
        value?: never;
        swing?: never;
        showMetronomeMark?: never;
        clickSubdivision: NonNullable<TempoPresentation["clickSubdivision"]>;
      }
  );

/** Tempo instructions from both legacy tempo markings and shared system instructions. */
export function measureTempoInstructions(measure: GlobalMeasure): Tempo[] {
  const instructions: Tempo[] = [...(measure.tempos ?? [])];
  for (const text of measure.systemText ?? []) {
    if (text.tempo) instructions.push({ ...text.tempo, text: text.text, location: text.position });
  }
  return instructions;
}

/** Where authored marker text sits relative to the marker's generated glyph or label. */
export type MarkerTextPlacement = "before" | "after" | "replace";

/**
 * Authored display text owned by a navigation marker. The marker stays
 * authoritative for navigation; this only changes what is printed.
 */
export interface MarkerText {
  content: TextContent;
  placement: MarkerTextPlacement;
}

/** A segno marker on a global measure (MNX segno). */
export interface Segno {
  location: RhythmicPosition;
  glyph?: string;
  color?: string;
  text?: MarkerText;
}

/** A fine marker on a global measure (MNX fine). */
export interface Fine {
  location: RhythmicPosition;
  color?: string;
  text?: MarkerText;
}

/** A coda marker on a global measure (MNX coda). */
export interface Coda {
  location: RhythmicPosition;
  glyph?: string;
  color?: string;
  text?: MarkerText;
}

/** MNX global-measure jump type. */
export type JumpType = "dc" | "dcAlCoda" | "dcAlFine" | "dsAlCoda" | "dsAlFine" | "segno" | "toCoda";

/** A jump direction on a global measure (MNX jump). */
export interface Jump {
  type: JumpType;
  location: RhythmicPosition;
  text?: MarkerText;
}

/** Gradual-tempo classification (cosmetic; BPM direction is authoritative). */
export type GradualTempoKind = "rit" | "accel";
export type TempoRampCurve = "linear" | "early" | "late" | "smooth";

/**
 * A gradual tempo change (ritardando / accelerando) playback curve on a global
 * measure (Viritura extension). Targets are quarter-note BPM or a multiplier
 * of the active starting tempo. Omitted curves retain legacy linear playback.
 */
export interface GradualTempoSpan {
  /** Start position within this measure. */
  position: RhythmicPosition;
  /** End position (may reference a later measure). */
  end: MeasureRhythmicPosition;
  /** Optional start BPM (quarter-note). Defaults to the tempo active at `position`. */
  startBpm?: number;
  /** Optional classification. Cosmetic; the BPM direction determines behavior. */
  kind?: GradualTempoKind;
  curve?: TempoRampCurve;
  /** Optional independently engraved system text owned by this ramp. */
  systemTextId?: string;
}

export type GradualTempo = GradualTempoSpan &
  ({ endBpm: number; endRatio?: never } | { endRatio: number; endBpm?: never });

/** Rehearsal mark display style. */
export type RehearsalMarkStyle = "boxed" | "circled" | "plain";

/** A rehearsal mark on a global measure (Viritura extension). */
export interface RehearsalMark {
  /** Inline text and optional SMuFL glyph runs. */
  text: TextContent;
  style?: RehearsalMarkStyle;
  /** Manual [dx, dy] offset in spatia (sp); +x right, +y up. Viritura extension. */
  manualOffset?: [number, number];
  /** Whether automatic collision avoidance may re-flow this mark. Unset/true =
   *  re-flow (default); false = pinned. Viritura extension. */
  avoidCollisions?: boolean;
}

// ═══════════════════════════════════════════
// Chord symbols
// ═══════════════════════════════════════════

/** Chord quality — aliased to the Viritura vendor `chord-quality` schema. */
export type ChordQuality = import("../raw/raw-viritura").ChordQuality;

/** Root or bass note of a chord (step + optional alteration). */
export interface ChordRoot {
  step: string;
  alter?: number;
}

/** One MusicXML frame position; a lower-fret barre endpoint may share a string with its played note. */
export interface FretboardNote {
  /** MusicXML numbering: 1 is the rightmost string. */
  string: number;
  /** Absolute fret; 0 denotes an open string. */
  fret: number;
  fingering?: string;
  /** Paired endpoints on the same fret, start on the higher-numbered string. */
  barre?: "start" | "stop";
}

export interface Fretboard {
  partId: string;
  frameStrings: number;
  frameFrets: number;
  firstFret?: { fret: number; text?: string; location?: "left" | "right" };
  /** Omitted strings are unplayed. */
  frameNotes: FretboardNote[];
  unplayed?: string;
}

/** A time-anchored harmony event rendered as a chord symbol above the staff. */
export interface ChordSymbol {
  position: RhythmicPosition;
  /** Structured root; may be absent for raw authored symbols and NC. Root or rawText is required. */
  root?: ChordRoot;
  /** Original authored text, preserved verbatim and checked against structured fields by the semantic resolver. */
  rawText?: string;
  quality?: ChordQuality;
  /** Authored suffix, including add/no/omit degrees; quality/extension describe its base harmony. */
  kindText?: string;
  bass?: ChordRoot;
  extension?: 6 | 7 | 9 | 11 | 13;
  /** Visual override only; the semantic resolver rejects contradictory or unsupported non-equivalent text. */
  textOverride?: string;
  /** Authored physical voicings, one per instrument; not used for chord playback. */
  fretboards?: Fretboard[];
  /** Kept in the score (for example to drive playback) but not engraved. MusicXML print-object="no". */
  hide?: boolean;
}

// ═══════════════════════════════════════════
// Measures
// ═══════════════════════════════════════════

/**
 * A global measure — score-wide properties shared across all parts (MNX "global.measures[n]").
 */
export interface GlobalMeasure {
  /** Unique ID */
  id?: string;
  /** Custom measure number override (MNX measure-number).
   *  When set, overrides the default sequential numbering. */
  number?: number;
  /** Time signature (only if changed at this measure) */
  time?: TimeSignature;
  /** Key signature (only if changed at this measure) */
  key?: KeySignature;
  /** Barline at end of measure */
  barline?: Barline;
  /** Repeat start marker */
  repeatStart?: RepeatStart;
  /** Repeat end marker */
  repeatEnd?: RepeatEnd;
  /** Volta bracket / alternate ending */
  ending?: Ending;
  /** Tempo markings in this measure */
  tempos?: Tempo[];
  /** Segno marker */
  segno?: Segno;
  /** Fine marker */
  fine?: Fine;
  /** Jump direction */
  jump?: Jump;
  /** Rehearsal mark (Viritura extension) */
  rehearsalMark?: RehearsalMark;
  /** Coda marker */
  coda?: Coda;
  /** Native MNX caesura shared by every staff at the ending barline. */
  caesura?: GlobalCaesura;
  /** Time-anchored ensemble holds, stored in `_x.viritura.fermatas`. */
  fermatas?: GlobalFermata[];
  /** Gradual tempo change (rit./accel.) playback curve (Viritura extension) */
  gradualTempo?: GradualTempo;
  /** Score-wide harmony events at rhythmic positions in this measure. */
  chordSymbols?: ChordSymbol[];
  /** Shared music-relative text, independent of any source part or staff. */
  systemText?: SystemText[];
}

/** One ensemble hold projected onto every voice sounding at its position. */
export interface GlobalFermata {
  id: string;
  /** Fraction of a whole note from the measure start. */
  position: RhythmicPosition;
  /** Total duration factor; omission means 2. Must be finite and at least 1. */
  multiplier?: number;
  /** Click behavior during the inserted hold; omission means silent. */
  clickBehavior?: "silent" | "keepClicking";
  /** Main-beat clicks at the resume tempo, fitted into the end of the sustained span. 0 disables. */
  leadInBeats?: number;
}

export interface GlobalCaesura extends Caesura {
  id?: RawCaesura["id"];
  _c?: RawCaesura["_c"];
  _x?: RawCaesura["_x"];
}

/**
 * A part-specific measure — the content for one part in one measure (MNX "parts[n].measures[m]").
 */
export interface PartMeasure {
  /** Clefs active in this measure */
  clefs?: PositionedClef[];
  /** Voices (sequences) in this measure */
  sequences: Sequence[];
  /** Arpeggio markings in this measure (MNX `arpeggios[]`) */
  arpeggios?: PartMeasureArpeggio[];
  /** Non-arpeggio bracket markings in this measure (MNX `nonArpeggios[]`) */
  nonArpeggios?: NonArpeggio[];
  /** Beams in this measure */
  beams?: Beam[];
  /** Standard dynamic groups in this measure, including gradual hairpins. */
  dynamics?: DynamicGroup[];
  /** Ottava markings in this measure */
  ottavas?: Ottava[];
  /** Part-wide harp pedal settings, independent of piano pedal spans. */
  harpPedals?: import("./harp").HarpPedalSetting[];
  /** Piano pedal markings in this measure */
  pedals?: Pedal[];
  /** Text expressions in this measure (e.g. "dolce", "rit.", "a tempo") */
  expressions?: TextExpression[];
  /** Simile marking: repeat the previous N measures (MNX `measureRepeat`). */
  measureRepeat?: MeasureRepeat;
  /** Staff-line configuration changes (MNX `staffConfigs[]`). */
  staffConfigs?: PositionedStaffConfig[];
  /** Native tablature tuning changes. An omitted position means the bar start. */
  stringConfigs?: PositionedStringConfig[];
  /** User-specified condensing override for this measure (Viritura extension).
   *  Values: "unison", "solo1", "solo2", "amalgamate", "divisi" */
  condensingOverride?: string;
  /**
   * Per-staff grouping-display occurrence overrides for this measure
   * (Viritura extension). Targets a specific staff of this part measure and
   * forces that staff's meter to the named mode, taking precedence over the
   * time signature's own occurrence override and the document house style.
   */
  groupingDisplayOverrides?: StaffGroupingDisplayOverride[];
  /**
   * Per-staff synchronous local meter changes/resets for this measure
   * onward (Viritura extension). Each entry sets a staff-local meter
   * distinct from the global meter (still synchronized to the shared
   * barline grid via `sharedDuration` or `fitMeasure`), or resets the staff
   * back to following the global meter. Declarations inherit until changed
   * or reset; see `./staffMeter`.
   */
  staffMeters?: StaffMeterChange[];
  /**
   * Provisional mid-part instrument and/or transposition changes
   * (Viritura extension), effective from their position onward; see
   * `./instrumentChange`.
   */
  instrumentChanges?: InstrumentChange[];
  /**
   * Overrides for labels the engraver generates on shared staves this part
   * owns in this measure (Viritura extension). At most one entry per slot.
   */
  condensingLabels?: CondensingLabelOverride[];
}

/**
 * Which generated shared-staff label an override targets: `entry` is the
 * label where the staff's condensing state changes ("a 2", "1.", an
 * instrument name); `unison` is the mid-measure "a N" where players join.
 */
export type CondensingLabelSlot = "entry" | "unison";

/** Display override for one generated shared-staff label. */
export interface CondensingLabelOverride {
  slot: CondensingLabelSlot;
  /** Literal text replacing the generated label. */
  text?: string;
  /** `true` hides the generated label. */
  hidden?: boolean;
}

/**
 * One staff-targeted grouping-display override
 * (`_x.viritura.groupingDisplayOverrides[]` on a part measure).
 */
export interface StaffGroupingDisplayOverride {
  /** 1-based staff number within this part. */
  staff: number;
  /** Forced grouping-display mode for this staff's meter. */
  groupingDisplay: GroupingDisplay;
}

/** Staff configuration payload (MNX `staff-config`). */
export type StaffConfig = RawStaffConfig;

/** Staff configuration positioned within a part measure (MNX `positioned-staff-config`). */
export type PositionedStaffConfig = WithVendor<
  Narrow<
    RawPositionedStaffConfig,
    {
      config: StaffConfig;
      position?: RhythmicPosition;
      staff?: number;
    }
  >,
  import("../raw/raw-viritura").PositionedStaffConfigExtensions
>;

/**
 * A counter printed with a measure-repeat sign so players can track which
 * iteration they are on.
 */
export interface MeasureRepeatCounter {
  count: number;
  placement?: MultiStaffPlacement;
}

/** MNX `yes-no-auto` override for a measure-repeat span number. */
export type MeasureRepeatDisplayNumber = "yes" | "no" | "auto";

/**
 * A simile marking: "repeat all music in the previous N measures".
 *
 * Only the first bar of a multi-bar repeat carries this; the bars it covers
 * encode nothing. The covered sequences are normally empty, but MNX permits
 * both the sign and notated content in the same bar.
 */
export interface MeasureRepeat {
  /** Number of measures to repeat. */
  number: number;
  counter?: MeasureRepeatCounter;
  /** Whether to print the repeat count above the sign. Unset and `auto` let
   *  the engraver decide by convention. */
  displayNumber?: MeasureRepeatDisplayNumber;
  /** Vertical origin of the glyph on the staff; unset means centred. */
  staffPosition?: number;
}

export interface IdPair {
  start: string;
  end: string;
}

export interface PartMeasureArpeggio {
  position: RhythmicPosition;
  span: IdPair;
  direction?: "up" | "down" | "auto";
  arrow?: boolean;
  id?: string;
}

export interface NonArpeggio {
  position: RhythmicPosition;
  span: IdPair;
  id?: string;
}

export function arpeggioStartsAtEvent(mark: PartMeasureArpeggio | NonArpeggio, event: NoteEvent): boolean {
  return getEventNoteheads(event).some(({ id }) => id === mark.span.start);
}

/**
 * Resolved measure: combines global + part-specific data for rendering.
 * This is what the layout engine and renderer work with.
 */
export interface ResolvedMeasure {
  /** Measure index (0-based) */
  index: number;
  /** Global properties */
  global: GlobalMeasure;
  /** Part-specific content */
  part: PartMeasure;
  /** Active time signature at this measure (inherited from previous if not set here) */
  activeTime: TimeSignature;
  /** Active key signature at this measure */
  activeKey: KeySignature;
}
