import type { GlobalMeasure } from "./measure";
import type { Part } from "./part";
import type {
  InstrumentNameDisplayDefaults,
  LayoutDefinition,
  LayoutProfile,
  PageSetupDefaults,
  ScoreDefinition,
} from "./layout";
import type { Sound } from "./kit";
import type { GroupingDisplay } from "./time";
import type { InstrumentChangeStyle, Performer } from "./performer";
import type { ScoreMixerSettings } from "./mixer";

/** Score-level metadata (title, composer, etc.) — stored in root _x.viritura.metadata. */
export interface ScoreMetadata {
  title?: string;
  subtitle?: string;
  composer?: string;
  lyricist?: string;
  arranger?: string;
  copyright?: string;
}

/** A generic font family for score text. Maps to a CSS generic family. */
export type FontFamily = "serif" | "sans-serif" | "monospace";

/** Horizontal alignment of a text run relative to its anchor. */
export type TextAlignment = "left" | "center" | "right";

/**
 * A partial text style override for one role. Any omitted field falls back to
 * the engine's built-in default for that role.
 */
export interface TextStyleOverride {
  /** Font size in staff spaces. */
  size?: number;
  family?: FontFamily;
  bold?: boolean;
  italic?: boolean;
  /** Fill color as #RRGGBB. */
  color?: string;
  align?: TextAlignment;
}

/** Bar-number typography uses the shared text-style fields that affect glyphs. */
export type BarNumberTextStyle = Pick<TextStyleOverride, "size" | "family" | "bold" | "italic">;

/**
 * Per-document text style overrides — a partial map of role name → partial
 * style. Stored in root `_x.viritura.textStyles` and merged over the engine
 * defaults at layout time. Roles: title, subtitle, composer, arranger,
 * staffLabel, pageNumber, tempo, pedalText, copyright, barNumber.
 */
export type TextStyles = Partial<Record<string, TextStyleOverride>>;

/** House-style defaults, with optional overrides on each score view. */
export interface BarNumberSettings {
  frequency?: "systemStarts" | "everyBar" | "hidden";
  /** `belowTopInstrument` is accepted only for legacy documents. */
  placement?: "aboveSystem" | "belowSystem" | "belowTopInstrument";
  /** Selected system locations; replaces legacy placement when present. */
  placements?: ("aboveSystem" | "belowSystem" | "belowTopInstrument")[];
  /** Layout-specific outer brackets, identified by their member part IDs. */
  aboveGroups?: string[][];
  horizontalAlignment?: "barline" | "center";
  /** Minimum distance from the musical staff, in staff spaces. */
  distance?: number;
  /** Reserve a vertically aligned row independently of local musical content. */
  onStaff?: boolean;
  /** Show the line of a reserved bar-number row. */
  showStaffLine?: boolean;
  showFirst?: boolean;
  /** Sparse typography override for this score view; inherits `textStyles.barNumber`. */
  style?: BarNumberTextStyle;
  /** @deprecated Use `textStyles.barNumber` or the score view's `style`. */
  family?: FontFamily;
  /** @deprecated Use `textStyles.barNumber.size` or the score view's `style.size`. */
  size?: number;
  /** @deprecated Use `textStyles.barNumber` or the score view's `style`. */
  bold?: boolean;
  /** @deprecated Use `textStyles.barNumber` or the score view's `style`. */
  italic?: boolean;
  enclosure?: "none" | "box" | "circle";
}

export const DEFAULT_BAR_NUMBER_SETTINGS: Required<
  Pick<
    BarNumberSettings,
    | "frequency"
    | "placement"
    | "horizontalAlignment"
    | "distance"
    | "onStaff"
    | "showStaffLine"
    | "showFirst"
    | "enclosure"
  >
> = {
  frequency: "systemStarts",
  placement: "belowSystem",
  horizontalAlignment: "barline",
  distance: 0.5,
  onStaff: false,
  showStaffLine: true,
  showFirst: false,
  enclosure: "none",
};

/** Glyph treatment, independent of placement, distribution, and scale. */
export type TimeSignatureRenderStyle = "standard" | "narrow" | "outsideStaff" | "singleNumber" | "noteValue";

/** Whether each staff or each staff group receives a meter. */
export type TimeSignatureDistribution = "perStaff" | "perGroup";

/** Whether brace groups count as one group for `perGroup` distribution. */
export type TimeSignatureGrandStaff = "include" | "exclude";

/** Vertical alignment relative to the target staff or staff group. */
export type TimeSignaturePosition = "center" | "top" | "bottom" | "above";

/** Printed treatment for MNX `display: "senzaMisura"`. */
export type SenzaMisuraDisplay = "open" | "hidden";

/**
 * Orthogonal time signature engraving settings. Omitted fields use standard
 * digits, one per staff, centered at 1× scale.
 */
export interface TimeSignatureSettings {
  renderStyle?: TimeSignatureRenderStyle;
  distribution?: TimeSignatureDistribution;
  grandStaff?: TimeSignatureGrandStaff;
  position?: TimeSignaturePosition;
  /** Scale multiplier over the selected render style's normal optical size. */
  scale?: number;
  /** Whether open-meter cadenza signs render as an X or are suppressed. */
  senzaMisura?: SenzaMisuraDisplay;
  /**
   * House-style grouping display, applied only when a meter's resolved beat
   * structure is structurally non-default for its count/unit. Ordinary/
   * default meters always stay `"standard"` regardless of this setting.
   */
  nonDefaultGroupingDisplay?: GroupingDisplay;
}

/**
 * Time signature styles chosen independently for full scores and for
 * single-part layouts: the large and spanning styles belong to the
 * conductor's score, while players read conventional in-staff meters.
 * Stored in root `_x.viritura.timeSignatures`; either side omitted engraves
 * `normal`.
 */
export interface TimeSignatureStyles {
  score?: TimeSignatureSettings;
  parts?: TimeSignatureSettings;
}

export interface ChordSymbolStyle {
  rootCase?: "uppercase" | "lowercaseMinor";
  majorSeventh?: "triangle" | "maj" | "M";
  minor?: "m" | "min" | "minus" | "none";
  diminished?: "symbol" | "dim";
  halfDiminished?: "symbol" | "minorFlatFive";
  augmented?: "plus" | "aug";
  extensions?: "superscript" | "baseline";
}

export const DEFAULT_CHORD_SYMBOL_STYLE: Required<ChordSymbolStyle> = {
  rootCase: "uppercase",
  majorSeventh: "triangle",
  minor: "m",
  diminished: "symbol",
  halfDiminished: "symbol",
  augmented: "plus",
  extensions: "superscript",
};

/** A selected source from a score sound profile. */
export interface PartSoundOverride {
  /** Stable profile-defined source ID, never a MIDI program number. */
  sourceId: string;
  /**
   * Profile this source belongs to. Lets different parts target different
   * profiles (e.g. some parts on a user VST profile, others on VirituraSounds)
   * within one score. Absent → the assignment-level `profileId` (back-compat
   * with scores authored before per-part profiles existed).
   */
  profileId?: string;
  /** Version of the per-part `profileId`'s rules. Absent → assignment-level. */
  profileVersion?: number;
}

/**
 * Score-scoped playback sound assignment, stored in root
 * `_x.viritura.soundProfile`. The `parts` map is keyed by stable MNX part ID.
 */
export interface SoundProfileAssignment {
  profileId: string;
  profileVersion: number;
  parts: Record<string, PartSoundOverride>;
}

/**
 * Identity of a picture attached to a score, stored in root
 * `_x.viritura.videoSync.media`.
 *
 * Deliberately carries no filesystem path and no media bytes. A score has to
 * open on another machine and round-trip through any MNX reader, so the video
 * stays a device-local binding that the user relinks; `contentHash` is what
 * makes that relink verifiable rather than a guess.
 */
export interface VideoMediaIdentity {
  /** File or clip name shown in the UI. Never a path. */
  displayName: string;
  /**
   * `sha256:<hex>` over sampled regions of a local file plus its byte length.
   * Absent for demo clips, which are identified by {@link demoSourceId}.
   */
  contentHash?: string;
  /**
   * Identifier of a clip from Viritura's built-in demo catalog. Such a clip
   * streams from a public URL, so it needs no device-local binding and can be
   * reattached automatically when the score is reopened.
   */
  demoSourceId?: string;
  /** Media duration in seconds, when known at attach time. */
  durationSeconds?: number;
}

/**
 * Score-to-picture synchronization settings, stored in root
 * `_x.viritura.videoSync`.
 *
 * MNX has no concept of picture, so the whole feature lives in one versioned
 * vendor object instead of scattering unrelated extensions across the document.
 */
export interface VideoSyncSettings {
  /** Schema version of this payload. */
  version: number;
  /** Attached picture identity; absent when settings exist but no media does. */
  media?: VideoMediaIdentity;
  /**
   * Media time (seconds) corresponding to score time zero. 120 means the score
   * starts two minutes into the picture; negative values place the score before
   * the first frame.
   */
  pictureOffsetSeconds: number;
  /** Whether the picture's production audio is audible. */
  pictureAudioEnabled: boolean;
  /**
   * Display-only offset applied to the picture timecode readout, for deliveries
   * that start at e.g. 01:00:00:00. Never affects the media time we seek to.
   */
  startTimecodeSeconds?: number;
  /**
   * Frame rate of the delivery, as an identifier rather than a decimal.
   *
   * NTSC rates are rational — 23.976 is exactly 24000/1001, and storing the
   * decimal drifts more than a frame per hour. Drop-frame is a labelling
   * convention rather than a distinct speed, so it rides along in the same id.
   * The browser exposes neither the file's true rate nor its drop-frame flag,
   * so this is declared by the user.
   */
  frameRate?: string;
  /**
   * Spotted moments in the picture. Stored here rather than against the score's
   * own timeline because they describe the film, and so must survive any amount
   * of rewriting of the music.
   */
  hitPoints?: HitPoint[];
}

/**
 * A moment in the picture that music is written against.
 *
 * Addressed in picture time because that is what it is: a fact about the film,
 * fixed while the score around it changes. Solving a cue means choosing bars,
 * meters and tempi that place a downbeat here.
 */
export interface HitPoint {
  /** Stable identifier, so a hit survives edits and reordering. */
  id: string;
  /**
   * Seconds from the picture's first frame. Independent of
   * `pictureOffsetSeconds`, so re-aligning picture against score does not move
   * hits relative to the film.
   */
  pictureSeconds: number;
  /** What happens on screen; free text from the spotting session. */
  label?: string;
  /**
   * Whether the solver must land a downbeat here. An unlocked hit is a
   * note-to-self the solver may ignore. Defaults to true.
   */
  locked?: boolean;
}

/** Metadata for a single lyric line (MNX lyric-line-metadata). */
export interface LyricLineMetadataEntry {
  label?: string;
  lang?: string;
}

/** Global lyrics configuration (MNX lyrics-global). */
export interface GlobalLyrics {
  lineMetadata?: Record<string, LyricLineMetadataEntry>;
  lineOrder: string[];
}

/** A stable token from a paste-and-distribute lyric source. */
export interface LyricWorkflowToken {
  /** Stable identity used by reflow and collaborative repair. */
  id: string;
  /** Authored syllable text. Omitted for an explicit melisma skip. */
  text?: string;
  /** MNX syllabic role for visible tokens. */
  type?: "start" | "middle" | "end" | "whole";
  /** True when the source contained an explicit underscore at this position. */
  skip?: boolean;
  /** Stable MNX event ID currently anchoring this token. Omitted when detached. */
  eventId?: string;
  /** Original part ID, used to diagnose an event moved between parts. */
  partId?: string;
  /** Original voice index, used to diagnose revoicing without silently reflowing. */
  sequenceIndex?: number;
}

/** Original source and token identities for one atomic lyric distribution. */
export interface LyricWorkflowSource {
  id: string;
  lineId: string;
  /** Verbatim text pasted by the user, retained for non-destructive re-syllabification. */
  text: string;
  /** BCP 47 language used for optional generated syllabification. */
  language?: string;
  tokens: LyricWorkflowToken[];
}

/** Repair metadata for paste, reflow, and collaborative lyric edits. */
export interface LyricWorkflow {
  sources: Record<string, LyricWorkflowSource>;
}

/** MNX support flags — declares which optional features the document uses. */
export interface Support {
  /** When true, every note with a visible accidental has accidentalDisplay set. */
  useAccidentalDisplay?: boolean;
  /** When true, all beaming is explicitly encoded in beams[]. */
  useBeams?: boolean;
  /** When true, lyric extender presence or absence is explicitly encoded. */
  useLyricExtenders?: boolean;
}

/**
 * The root score document — our in-memory model.
 * This is what the MNX parser produces and what the renderer consumes.
 */
export interface Score {
  /** MNX version info */
  mnx: {
    version: number;
    /** Optional support flags declaring which features the document uses. */
    support?: Support;
  };
  /** Global data shared across all parts */
  global: {
    measures: GlobalMeasure[];
    /** Global lyrics configuration */
    lyrics?: GlobalLyrics;
    /** Named GM-MIDI sounds (used by drum-kit components and other instruments). */
    sounds?: Record<string, Sound>;
  };
  /** Instrument parts */
  parts: Part[];
  /** People who each play two or more parts (MNX `performers`). */
  performers?: Performer[];
  /** MNX layout definitions (staff groupings, brackets, braces) */
  layouts?: LayoutDefinition[];
  /** MNX score definitions (page/system structure with layout references) */
  scores?: ScoreDefinition[];
  /** Independent score/part page defaults (root `_x.viritura.pageSetupDefaults`). */
  pageSetupDefaults?: PageSetupDefaults;
  /** House-style instrument labels per role (root `_x.viritura.instrumentNameDisplayDefaults`). */
  instrumentNameDisplayDefaults?: InstrumentNameDisplayDefaults;
  /** Additional named layout profiles (root `_x.viritura.layoutProfiles`). */
  layoutProfiles?: LayoutProfile[];
  /** Score-level metadata (title, composer, etc.) */
  metadata?: ScoreMetadata;
  /** Per-document text style overrides (root _x.viritura.textStyles). */
  textStyles?: TextStyles;
  /** Document defaults, stored in root `_x.viritura.barNumbers`. */
  barNumbers?: BarNumberSettings;
  /** Time signature engraving styles (root `_x.viritura.timeSignatures`). */
  timeSignatures?: TimeSignatureStyles;
  /** Chord-symbol engraving style (root `_x.viritura.chordSymbolStyle`). */
  chordSymbolStyle?: ChordSymbolStyle;
  /** Score-wide change-label visibility (`_x.viritura.instrumentChangeStyle`). */
  instrumentChangeStyle?: InstrumentChangeStyle;
  /** Per-part playback sound assignments (root `_x.viritura.soundProfile`). */
  soundProfile?: SoundProfileAssignment;
  /** Saved channel, group, and master controls (root `_x.viritura.mixer`). */
  mixer?: ScoreMixerSettings;
  /** Score-to-picture synchronization settings (root `_x.viritura.videoSync`). */
  videoSync?: VideoSyncSettings;
  /** Paste/reflow source text and stable token anchors (root `_x.viritura.lyricWorkflow`). */
  lyricWorkflow?: LyricWorkflow;
}
