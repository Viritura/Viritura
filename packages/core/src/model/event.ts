import type { NoteValueBase, StemDirection } from "../enums";
import type {
  BracketEnclosure as RawBracketEnclosure,
  AccidentalDisplay as RawAccidentalDisplay,
  Written as RawWritten,
  Note as RawNote,
  Staccato as RawStaccato,
  Staccatissimo as RawStaccatissimo,
  Spiccato as RawSpiccato,
  Tenuto as RawTenuto,
  Accent as RawAccent,
  StrongAccent as RawStrongAccent,
  SoftAccent as RawSoftAccent,
  StressMarking as RawStress,
  UnstressMarking as RawUnstress,
  TremoloSingle as RawTremolo,
  BowDirection as RawBowDirection,
  Fermata as RawFermata,
  Arpeggio as RawArpeggio,
  EventLyricLineExtender as RawLyricExtender,
  NoteMarkings as RawNoteMarkings,
  SlideIntoNote as RawSlideIntoNote,
  SlideOutOfNote as RawSlideOutOfNote,
} from "../raw";
import type { Pitch } from "./pitch";
import type { KitNote } from "./kit";
import type { Narrow, WithVendor } from "./_derive";

/**
 * Duration (MNX note value).
 */
export interface Duration {
  /** Base note value type */
  base: NoteValueBase;
  /** Number of augmentation dots */
  dots?: number;
}

/**
 * Tie reference (MNX `tie`). Derived directly from MNX raw — the decoded
 * shape is identical to the wire shape (target id, targetType enum, side,
 * lv flag, plus global-attrs).
 */
export type Tie = import("../raw").Tie;

/**
 * Enclosure symbol shared by notes, rests and accidentals.
 */
export type BracketEnclosureSymbol = RawBracketEnclosure["symbol"];

/** MNX bracket enclosure, including its global attributes. */
export type BracketEnclosure = RawBracketEnclosure;

/** Backwards-compatible names for accidental display controls. */
export type AccidentalEnclosureSymbol = BracketEnclosureSymbol;
export type AccidentalEnclosure = BracketEnclosure;

/**
 * Accidental display control (MNX accidentalDisplay). Derived from MNX raw.
 */
export type AccidentalDisplay = RawAccidentalDisplay;

/**
 * Written pitch information for transposed scores (MNX `written`).
 * Derived from MNX raw.
 */
export type Written = RawWritten;

/**
 * A single note within an event (a chord can have multiple notes).
 * Derived from MNX raw `note`, with `pitch` narrowed to our `Pitch` type
 * (raw uses an open `octave: number`; we narrow to `Octave = 0..9`).
 *
 * `notehead` overrides the default notehead for this individual note.
 */
export type Note = Narrow<RawNote, { pitch: Pitch; notehead?: import("./kit").Notehead }>;

/** MNX-generated slide-in type; these are notation marks, not timed playback curves. */
export type SlideInType = RawSlideIntoNote["type"];

/** MNX-generated slide-out type; these are notation marks, not timed playback curves. */
export type SlideOutType = RawSlideOutOfNote["type"];

/** MNX-generated note slide-in object, including schema global attributes. */
export type SlideInMarking = RawSlideIntoNote;

/** MNX-generated note slide-out object, including schema global attributes. */
export type SlideOutMarking = RawSlideOutOfNote;

/** MNX-generated note-attached markings, distinct from event articulations. */
export type NoteMarkings = RawNoteMarkings;

/** Staccato marking. Derived from MNX raw `staccato`. */
export type Staccato = RawStaccato;

/** Staccatissimo (wedge staccato) marking. Derived from MNX raw. */
export type Staccatissimo = RawStaccatissimo;

/** Staccatissimo wedge variant (Viritura extension; not in MNX spec). */
export interface StaccatissimoWedge {
  placement?: Placement;
}

/** Spiccato marking (staccatissimo stroke, SMuFL U+E4AA). Derived from MNX raw. */
export type Spiccato = RawSpiccato;

/** Tenuto marking. Derived from MNX raw. */
export type Tenuto = RawTenuto;

/** Accent marking (MNX `accent`). Has only `placement` per MNX v15 spec. */
export type Accent = RawAccent;

/** Strong accent (marcato) marking. Derived from MNX raw. */
export type StrongAccent = RawStrongAccent;

/** Soft accent (Bartók accent) marking — a hairpin-like wedge (<>). Derived from MNX raw. */
export type SoftAccent = RawSoftAccent;

/** Stress marking. Derived from MNX raw `stress-marking`. */
export type Stress = RawStress;

/** Unstress marking. Derived from MNX raw `unstress-marking`. */
export type Unstress = RawUnstress;

/** Single-note tremolo marking (1–3 slashes on the stem). Derived from MNX raw `tremolo-single`. */
export type Tremolo = RawTremolo;

/**
 * Bow direction marking (MNX `bowDirection`). Derived from MNX raw.
 * `direction` (required): up = upbow (V), down = downbow (⊓).
 */
export type BowDirection = RawBowDirection;

/** Standard MNX breath-mark symbol type. */
export type BreathMarkSymbol = "comma" | "tick" | "upbow" | "salzedo" | "auto";

/** Breath mark — indicates a breathing point between notes. */
export interface BreathMark {
  /** Symbol style. Omitted and `auto` both leave the choice to the engraver. */
  symbol?: BreathMarkSymbol;
  placement?: Placement;
}

/** Arpeggio direction. */
export type ArpeggioDirection = RawArpeggio["direction"];

/** Caesura style variants (MNX `caesura-shape`). */
export type CaesuraStyle = "normal" | "thick" | "short" | "curved";

/** A caesura (break) marking on an event (native MNX since schema v36). */
export interface Caesura {
  /** Style variant (default: "normal"). */
  style?: CaesuraStyle;
  /** Number of strokes (default: 2). SMuFL only defines a single-stroke
   *  glyph (`caesuraSingleStroke`), so `marks: 1` only renders distinctly
   *  for the "normal"/"short" shapes; "thick"/"curved" fall back to their
   *  standard double-stroke glyph regardless of `marks`. */
  marks?: 1 | 2;
}

/** Fermata visual symbol (MNX `fermata-symbol`). Derived from MNX raw. */
export type FermataSymbol = NonNullable<RawFermata["symbol"]>;

/** Fermata pause duration (MNX `fermata-duration`). Derived from MNX raw. */
export type FermataDuration = NonNullable<RawFermata["duration"]>;

/** Symbol placement (MNX `placement` — above/below/auto). */
export type Placement = NonNullable<RawStaccato["placement"]>;

/** Up/down/auto direction (MNX `up-down-auto`). */
export type UpDownAuto = NonNullable<RawStrongAccent["pointing"]>;

/** Up/down direction (MNX `up-down`). */
export type UpDown = RawBowDirection["direction"];

/** Direction hint for a sequence's stem/notation side (MNX `direction-hint`).
 *  Omitting the field means `auto`. The hint resolves stem direction only
 *  while another sequence in the same part measure engraves visible content. */
export type DirectionHint = import("../raw").DirectionHint;

/** Fermata (hold) marking on a note or rest. Derived from MNX raw. */
export type Fermata = WithVendor<RawFermata, import("../raw/raw-viritura").FermataExtensions>;

/** Wavy trill-extension line ending at another event. */
export interface TrillExtension {
  target: string;
  /** Which rhythmic edge of the target event ends the line. Defaults to "start". */
  targetEdge?: "start" | "end";
}

/** Trill ornament marking, optionally followed by a wavy extension line. */
export interface Trill {
  /** Accidental alteration: -1 = flat, 0 = natural, 1 = sharp */
  accidental?: number;
  /** Whether to display the initial trill symbol. Defaults to true. */
  showSymbol?: boolean;
  /** Wavy extension line from this event to a target event. */
  extension?: TrillExtension;
}

/** Ornament type variants — aliased to the Viritura vendor `ornament-type` schema. */
export type OrnamentType = import("../raw/raw-viritura").OrnamentType;

/** Fingering annotation — a digit (0–5) placed near a notehead. */
export interface Fingering {
  /** Finger number: 0 (thumb in some traditions), 1–5. */
  finger: number;
}

/**
 * Event markings — articulations and other note-level annotations (MNX markings).
 */
export interface Markings {
  staccato?: Staccato;
  staccatissimo?: Staccatissimo;
  staccatissimoWedge?: StaccatissimoWedge;
  spiccato?: Spiccato;
  accent?: Accent;
  tenuto?: Tenuto;
  strongAccent?: StrongAccent;
  softAccent?: SoftAccent;
  stress?: Stress;
  unstress?: Unstress;
  tremolo?: Tremolo;
  breath?: BreathMark;
  /** Bow direction marking (MNX `bowDirection`). */
  bowDirection?: BowDirection;
  trill?: Trill;
  ornaments?: OrnamentType[];
  /** Caesura (break) marking (native MNX since schema v36). */
  caesura?: Caesura;
  /** Fingering annotations (digits placed near noteheads). */
  fingerings?: Fingering[];
}

/**
 * MNX "space" element — a rhythmic gap that advances time without rendering.
 */
export interface Space {
  type: "space";
  /** Duration as a fraction [numerator, denominator] */
  duration: [number, number];
}

/** Syllable type for a lyric (MNX event-lyric-line-type). */
export type LyricLineType = "start" | "middle" | "end" | "whole";

export type LyricExtender = RawLyricExtender;

/** A single lyric line entry on an event (MNX event-lyric-line). */
export interface LyricLine {
  /** The syllable text */
  text: string;
  /** Syllable type indicating word continuation */
  type?: LyricLineType;
  extender?: LyricExtender;
}

/**
 * Lyrics attached to an event (MNX lyrics).
 * The lines map keys are lyric line IDs (e.g., "1", "2" for verse numbers).
 */
export interface Lyrics {
  lines?: Record<string, LyricLine>;
}

/** Slur line type (MNX lineType). */
export type SlurLineType = "solid" | "dashed" | "dotted";

/** Slur side (MNX side / sideEnd). `"auto"` and omission both mean automatic placement. */
export type SlurSide = "up" | "down" | "auto";

/**
 * Per-slur shape override stored in `_x.viritura.shape`.
 *
 * Each field is a `[dx, dy]` delta in spatia (sp) applied on top of the
 * engine-computed bezier point. Used by engrave-mode handle drags so user
 * edits compose with automatic collision avoidance.
 */
export interface SlurShape {
  /** Start endpoint (p0) delta in sp. */
  p0?: [number, number];
  /** First control point (p1) delta in sp. */
  p1?: [number, number];
  /** Second control point (p2) delta in sp. */
  p2?: [number, number];
  /** End endpoint (p3) delta in sp. */
  p3?: [number, number];
}

/** Slur reference (MNX slur). */
export interface Slur {
  target: string;
  side?: SlurSide;
  sideEnd?: SlurSide;
  lineType?: SlurLineType;
  startNote?: string;
  endNote?: string;
  /** Viritura vendor extension: per-handle bezier overrides for engrave mode. */
  shape?: SlurShape;
}

/** Glissando line style. */
export type GlissandoStyle = "straight" | "wavy";

/** Musical meaning of a glissando-family line, independent of its label. */
export type GlissandoKind = "glissando" | "portamento";

export type GlissandoPlaybackType = "chromatic" | "diatonic" | "pitch-bend" | "harp-pedals";

/** Glissando line connecting two notes at different pitches. */
export interface Glissando {
  target: string;
  kind?: GlissandoKind;
  style?: GlissandoStyle;
  /** Omission uses harp pedals for active harp glissandos, otherwise diatonic or pitch bend for portamento. */
  playbackType?: GlissandoPlaybackType;
  text?: string;
  showText?: boolean;
}

/**
 * Playback-only overrides (`event._x.viritura.playback`). An omitted field keeps
 * the value derived from the notation; `offsetMs` is a timing nudge where
 * positive plays later.
 */
export type EventPlayback = import("../raw/raw-viritura").EventPlayback;

/** Playing technique a sample library realizes for a note. */
export type PlaybackTechnique = NonNullable<EventPlayback["technique"]>;

/** How a note joins the note before it. */
export type PlaybackConnection = NonNullable<EventPlayback["connection"]>;

export type LegatoSpeed = NonNullable<EventPlayback["legatoSpeed"]>;

/**
 * An event is a single rhythmic moment: a note, chord, or rest.
 * This is the fundamental unit of content in a sequence.
 */
export interface NoteEvent {
  type: "event";
  /** Unique ID */
  id?: string;
  /** Duration of this event */
  duration: Duration;
  /** Notes in this event (empty/undefined = rest) */
  notes?: Note[];
  /** Drum kit hits in this event (MNX `kitNotes`). Only on percussion parts. */
  kitNotes?: KitNote[];
  /** If present, this is a rest. staffPosition overrides default vertical position. */
  rest?: import("../raw").Rest;
  /** Cross-staff override: render this event on the specified staff number (1-indexed) */
  staff?: number;
  /** Stem direction override */
  stemDirection?: StemDirection;
  /** Slurs starting from this event */
  slurs?: Slur[];
  /** Glissando lines starting from this event */
  glissandos?: Glissando[];
  /** Playback-only performance overrides */
  playback?: EventPlayback;
  /** Articulation markings */
  markings?: Markings;
  /** Native MNX fermata (event-level since v15). */
  fermata?: Fermata;
  /** Lyrics attached to this event */
  lyrics?: Lyrics;
}

/** Grace note type — how the grace notes affect timing (MNX grace-type). */
export type GraceType = "makeTime" | "stealFollowing" | "stealPrevious";

/** A grace note container (MNX grace). */
export interface Grace {
  type: "grace";
  /** The events within this grace note group */
  content: NoteEvent[];
  /** How the grace notes affect timing */
  graceType?: GraceType;
  /** Whether to display a slash through the flag/beam */
  slash?: boolean;
  /** Optional rendering color (MNX `color`, e.g. "#ff0000"). */
  color?: string;
}

/** Duration specification for a tuplet (inner or outer). */
export interface TupletDuration {
  duration: Duration;
  multiple: number;
}

/** MNX `yes-no-auto` for tuplet bracket display. */
export type TupletBracket = "yes" | "no" | "auto";

/** MNX `tuplet-display-setting` for showNumber / showValue. */
export type TupletDisplaySetting = "noNumber" | "inner" | "both";

/** Links measure-local tuplet fragments into one cross-barline tuplet. */
export interface TupletSpan {
  id: string;
  type: "start" | "continue" | "stop";
}

/** A tuplet container (MNX tuplet). */
export interface Tuplet {
  type: "tuplet";
  /** Inner duration: what the content actually spans */
  inner: TupletDuration;
  /** Outer duration: the notated duration the tuplet replaces */
  outer: TupletDuration;
  /** The events (or nested tuplets) within this tuplet */
  content: SequenceContent[];
  /** Whether to show the tuplet bracket (MNX `bracket`). Default: auto. */
  bracket?: TupletBracket;
  /** Which number(s) to display (MNX `showNumber`). Default: inner. */
  showNumber?: TupletDisplaySetting;
  /** Which note value(s) to display (MNX `showValue`). Default: absent. */
  showValue?: TupletDisplaySetting;
  /** Vertical placement (MNX `placement`, above/below/auto) for the tuplet
   *  bracket/number. */
  placement?: Placement;
  /** Cross-staff tuplet: render on the specified staff number (1-indexed). */
  staff?: number;
  /** Cross-barline relationship (Viritura extension `_x.viritura.span`). */
  span?: TupletSpan;
}

/** Multi-note tremolo container (MNX tremolo). */
export interface MultiNoteTremolo {
  type: "tremolo";
  /** The two events in this tremolo */
  content: NoteEvent[];
  /** Number of tremolo slashes (1, 2, or 3) */
  marks: number;
  /** Outer duration: the total notated duration the tremolo occupies */
  outer: TupletDuration;
  /** Individual note duration override (MNX individual-duration). */
  individualDuration?: Duration;
}

/**
 * Visual duration for a full-measure rest (MNX fullMeasure).
 */
export interface FullMeasure {
  /** Stable identifier of the rest, when present. */
  id?: string;
  /** The visual duration to display (e.g., whole rest) */
  visualDuration: Duration;
  /** Explicit staff position override (MNX staffPosition). 0 = middle line, positive = up. */
  staffPosition?: number;
  /** Native MNX fermata on this meter-independent bar rest. */
  fermata?: Fermata;
  /** Native markings on this full-measure rest. */
  markings?: import("../raw").RestMarkings;
  /** Caesura attached to this rest at the end of the measure. */
  caesura?: Caesura;
}

/**
 * A sequence is a single voice within a measure (MNX "sequence").
 * Multiple sequences in one measure = multiple voices.
 */
export interface Sequence {
  /** Content items (events, tuplets, grace notes, spaces) */
  content: SequenceContent[];
  /** Full-measure rest indicator */
  fullMeasure?: FullMeasure;
  /** Staff number for this sequence (1-indexed; used in grand staff / organ parts) */
  staff?: number;
  /** Voice name for this sequence (MNX voice identifier) */
  voice?: string;
  /** Stem/notation-side hint for this sequence (MNX `directionHint`).
   *  Omitting the field means `auto`. */
  directionHint?: DirectionHint;
}

/**
 * Content within a sequence — discriminated union of all content types.
 */
export type SequenceContent = NoteEvent | Tuplet | Grace | MultiNoteTremolo | Space;

/**
 * Type guard: narrow SequenceContent to NoteEvent.
 */
export function isNoteEvent(item: SequenceContent): item is NoteEvent {
  return item.type === "event";
}

/** Noteheads in engraving order: pitched notes followed by kit notes. */
export function getEventNoteheads(event: NoteEvent): readonly (Note | KitNote)[] {
  if (!event.notes?.length) return event.kitNotes ?? [];
  if (!event.kitNotes?.length) return event.notes;
  return [...event.notes, ...event.kitNotes];
}

/** Whether an event carries at least one pitched or kit notehead. */
export function hasEventNoteheads(event: Pick<NoteEvent, "notes" | "kitNotes">): boolean {
  return (event.notes?.length ?? 0) > 0 || (event.kitNotes?.length ?? 0) > 0;
}

/**
 * Helper: is this event a rest?
 */
export function isRest(event: NoteEvent): boolean {
  if (event.rest !== undefined) return true;
  const hasNotes = event.notes && event.notes.length > 0;
  const hasKitNotes = event.kitNotes && event.kitNotes.length > 0;
  return !hasNotes && !hasKitNotes;
}
