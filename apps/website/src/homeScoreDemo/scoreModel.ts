export type DurationBase = "half" | "quarter" | "eighth" | "16th";

export interface DemoDuration {
  readonly base: DurationBase;
  readonly dots: 0 | 1;
  readonly label: string;
  /** Length in ticks; a beat is 24 ticks so dotted 16ths and eighth triplets both stay integral. */
  readonly steps: number;
}

export interface DemoDurationOption extends DemoDuration {
  readonly dots: 0;
  readonly glyph: string;
}

export const STEPS_PER_BEAT = 24;
/** A 32nd-note grid allows entry immediately after a dotted 16th. */
export const RULER_STEP = STEPS_PER_BEAT / 8;

export const BASE_STEPS: Readonly<Record<DurationBase, number>> = {
  half: STEPS_PER_BEAT * 2,
  quarter: STEPS_PER_BEAT,
  eighth: STEPS_PER_BEAT / 2,
  "16th": STEPS_PER_BEAT / 4,
};

export const DURATIONS = [
  { base: "half", dots: 0, label: "Half", steps: BASE_STEPS.half, glyph: "\uECA3" },
  { base: "quarter", dots: 0, label: "Quarter", steps: BASE_STEPS.quarter, glyph: "\uECA5" },
  { base: "eighth", dots: 0, label: "Eighth", steps: BASE_STEPS.eighth, glyph: "\uECA7" },
  { base: "16th", dots: 0, label: "16th", steps: BASE_STEPS["16th"], glyph: "\uECA9" },
] as const satisfies readonly DemoDurationOption[];

export function withDot(duration: DemoDurationOption, dotted: boolean): DemoDuration {
  if (!dotted) return duration;
  const { base, label, steps } = duration;
  return { base, dots: 1, label: `Dotted ${label.toLowerCase()}`, steps: steps * 1.5 };
}

export type PartKey = "trombone1" | "trombone2" | "bassTrombone" | "tuba";

export interface DemoClef {
  readonly sign: "C" | "F";
  readonly staffPosition: number;
  readonly middleLine: number;
  readonly minPitch: number;
  readonly maxPitch: number;
}

// Diatonic pitch numbers: octave * 7 + step index (C = 0).
const TENOR_CLEF: DemoClef = { sign: "C", staffPosition: 2, middleLine: 26, minPitch: 17, maxPitch: 33 }; // A3; F2-A4
const BASS_CLEF: DemoClef = { sign: "F", staffPosition: 2, middleLine: 22, minPitch: 7, maxPitch: 28 }; // D3; C1-C4

export const PARTS: readonly {
  readonly key: PartKey;
  readonly id: string;
  readonly name: string;
  readonly instrumentName?: string;
  readonly clef: DemoClef;
}[] = [
  { key: "trombone1", id: "trombone-1", name: "Trombone 1", instrumentName: "Trombone", clef: TENOR_CLEF },
  { key: "trombone2", id: "trombone-2", name: "Trombone 2", instrumentName: "Trombone", clef: TENOR_CLEF },
  { key: "bassTrombone", id: "trombone-3", name: "Bass Trombone", clef: BASS_CLEF },
  { key: "tuba", id: "tuba", name: "Tuba", clef: BASS_CLEF },
];

export interface DemoStaffSpec {
  readonly label: string;
  readonly engravedLabel?: string | null;
  readonly parts: readonly PartKey[];
  readonly clef: DemoClef;
}

/** Each condensed staff sits directly above the two parts it condenses. */
export const STAVES: readonly DemoStaffSpec[] = [
  { label: "Trombones 1.2", engravedLabel: null, parts: ["trombone1", "trombone2"], clef: TENOR_CLEF },
  { label: "Trombone 1", parts: ["trombone1"], clef: TENOR_CLEF },
  { label: "Trombone 2", parts: ["trombone2"], clef: TENOR_CLEF },
  { label: "B. Tbn. + Tuba", engravedLabel: "Bass Trombone\nTuba", parts: ["bassTrombone", "tuba"], clef: BASS_CLEF },
  { label: "Bass Trombone", parts: ["bassTrombone"], clef: BASS_CLEF },
  { label: "Tuba", parts: ["tuba"], clef: BASS_CLEF },
];

export type DemoStaff = number;
export type CondensedRoute = 0 | 1 | 2;

export const CONDENSING_ROUTES = [
  { route: 0, label: "a 2", target: "both players" },
  { route: 1, label: "1.", target: "the upper player" },
  { route: 2, label: "2.", target: "the lower player" },
] as const;

export const PITCH_STEPS = ["C", "D", "E", "F", "G", "A", "B"] as const;

type MnxValue = Readonly<Record<string, unknown>>;

export interface TupletSpec {
  /** Tick span of the whole tuplet within its measure. */
  readonly start: number;
  readonly end: number;
  readonly inner: MnxValue;
  readonly outer: MnxValue;
}

export interface DemoNote {
  readonly measure: number;
  readonly step: number;
  readonly pitch: number;
  readonly alter?: number;
  readonly duration: DemoDuration;
  /** Tied into the next note when it continues the same pitch without a gap. */
  readonly tied?: boolean;
  /** A written rest; edits that overlap it replace it, and new gaps are filled with generated rests. */
  readonly rest?: boolean;
  readonly tuplet?: TupletSpec;
  readonly accidentalDisplay?: MnxValue;
  readonly markings?: MnxValue;
  readonly eventId?: string;
  readonly slurs?: readonly MnxValue[];
}

export type DemoScore = Readonly<Record<PartKey, readonly DemoNote[]>>;

export interface DemoNoteSelection {
  readonly staff: DemoStaff;
  readonly note: DemoNote;
  readonly parts: readonly PartKey[];
}
