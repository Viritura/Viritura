export interface DemoDuration {
  readonly base: "half" | "quarter" | "eighth" | "16th";
  readonly dots: 0 | 1;
  readonly label: string;
  readonly steps: number;
}

export interface DemoDurationOption extends DemoDuration {
  readonly glyph: string;
}

export const DURATIONS: readonly DemoDurationOption[] = [
  { base: "half", dots: 1, label: "Dotted half", steps: 12, glyph: "\uECA3\uECB7" },
  { base: "half", dots: 0, label: "Half", steps: 8, glyph: "\uECA3" },
  { base: "quarter", dots: 0, label: "Quarter", steps: 4, glyph: "\uECA5" },
  { base: "eighth", dots: 0, label: "Eighth", steps: 2, glyph: "\uECA7" },
  { base: "16th", dots: 0, label: "16th", steps: 1, glyph: "\uECA9" },
];

const DOTTED_EIGHTH: DemoDuration = { base: "eighth", dots: 1, label: "Dotted eighth", steps: 3 };

export type PartKey = "trombone1" | "trombone2" | "bassTrombone" | "tuba";
export type DemoScore = Readonly<Record<PartKey, readonly DemoNote[]>>;

interface DemoClef {
  readonly sign: "C" | "F";
  readonly staffPosition: number;
  readonly middleLine: number;
  readonly minPitch: number;
  readonly maxPitch: number;
}

// Diatonic pitch numbers: octave * 7 + step index (C = 0).
const TENOR_CLEF: DemoClef = { sign: "C", staffPosition: 2, middleLine: 26, minPitch: 19, maxPitch: 33 }; // A3; A2-A4
const BASS_CLEF: DemoClef = { sign: "F", staffPosition: 2, middleLine: 22, minPitch: 7, maxPitch: 28 }; // D3; C1-C4

export const PARTS: readonly {
  readonly key: PartKey;
  readonly id: string;
  readonly name: string;
  readonly clef: DemoClef;
}[] = [
  { key: "trombone1", id: "trombone-1", name: "Trombone 1", clef: TENOR_CLEF },
  { key: "trombone2", id: "trombone-2", name: "Trombone 2", clef: TENOR_CLEF },
  { key: "bassTrombone", id: "trombone-3", name: "Bass Trombone", clef: BASS_CLEF },
  { key: "tuba", id: "tuba", name: "Tuba", clef: BASS_CLEF },
];

export interface DemoStaffSpec {
  readonly label: string;
  readonly parts: readonly PartKey[];
  readonly clef: DemoClef;
}

/** Each condensed staff sits directly above the two parts it condenses. */
export const STAVES: readonly DemoStaffSpec[] = [
  { label: "Trombones 1.2", parts: ["trombone1", "trombone2"], clef: TENOR_CLEF },
  { label: "Trombone 1", parts: ["trombone1"], clef: TENOR_CLEF },
  { label: "Trombone 2", parts: ["trombone2"], clef: TENOR_CLEF },
  { label: "B. Tbn. + Tuba", parts: ["bassTrombone", "tuba"], clef: BASS_CLEF },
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

const PITCH_STEPS = ["C", "D", "E", "F", "G", "A", "B"] as const;
// E major: F, C, G and D are sharp.
const KEY_FIFTHS = 4;
const SHARPENED_STEPS: ReadonlySet<string> = new Set(["F", "C", "G", "D"]);
export const FIRST_BAR_NUMBER = 7;
const MEASURE_COUNT = 4;
export const STEPS_PER_BEAT = 4;
export const STEPS_PER_MEASURE = 3 * STEPS_PER_BEAT;

export interface DemoNote {
  readonly measure: number;
  readonly step: number;
  readonly pitch: number;
  readonly duration: DemoDuration;
  /** Tied into the next note when it continues the same pitch without a gap. */
  readonly tied?: boolean;
}

export interface DemoNoteSelection {
  readonly staff: DemoStaff;
  readonly note: DemoNote;
  readonly parts: readonly PartKey[];
}

const [DOTTED_HALF, HALF, QUARTER, , SIXTEENTH] = DURATIONS as readonly [
  DemoDurationOption,
  DemoDurationOption,
  DemoDurationOption,
  DemoDurationOption,
  DemoDurationOption,
];

type SeedNote = readonly [step: number, pitch: number, duration: DemoDuration, tied?: boolean];

function seed(measures: readonly (readonly SeedNote[])[]): DemoNote[] {
  return measures.flatMap((notes, measure) =>
    notes.map(([step, pitch, duration, tied]) => ({ measure, step, pitch, duration, ...(tied ? { tied } : {}) })),
  );
}

const DOTTED_FIGURE: readonly SeedNote[] = [
  [0, 25, DOTTED_EIGHTH],
  [3, 27, SIXTEENTH],
  [4, 28, QUARTER],
];
const RISING_FIGURE: readonly SeedNote[] = [
  [0, 24, DOTTED_EIGHTH],
  [3, 25, SIXTEENTH],
  [4, 27, QUARTER],
  [8, 28, QUARTER],
];

// Respighi, The Fountains of Rome, III, low brass after rehearsal 11
// (Ricordi, 1918); see mnx/fixtures/notation/trevi-low-brass.mnx.
export const INITIAL_SCORE: DemoScore = {
  trombone1: seed([
    DOTTED_FIGURE,
    [[8, 25, QUARTER]],
    RISING_FIGURE,
    [
      [0, 31, SIXTEENTH],
      [1, 30, DOTTED_EIGHTH, true],
      [4, 30, HALF],
    ],
  ]),
  trombone2: seed([
    [...DOTTED_FIGURE, [8, 23, QUARTER]],
    [
      [0, 24, HALF],
      [8, 25, QUARTER],
    ],
    RISING_FIGURE,
    [[0, 25, DOTTED_HALF]],
  ]),
  bassTrombone: seed([
    [
      [0, 25, DOTTED_EIGHTH],
      [3, 20, SIXTEENTH],
      [4, 21, QUARTER],
      [8, 23, QUARTER],
    ],
    [[0, 24, HALF]],
    [[8, 20, QUARTER]],
    [
      [0, 16, HALF],
      [8, 20, QUARTER],
    ],
  ]),
  tuba: seed([
    [
      [0, 18, DOTTED_EIGHTH],
      [3, 20, SIXTEENTH],
      [4, 21, QUARTER],
    ],
    [[8, 13, QUARTER]],
    [
      [0, 16, HALF],
      [8, 13, QUARTER],
    ],
    [
      [0, 9, HALF],
      [8, 13, QUARTER],
    ],
  ]),
};

export function snapStep(step: number, duration: DemoDuration): number {
  return Math.max(0, Math.min(STEPS_PER_MEASURE - duration.steps, Math.round(step / duration.steps) * duration.steps));
}

export function clampPitch(staff: DemoStaff, pitch: number): number {
  const { minPitch, maxPitch } = STAVES[staff]!.clef;
  return Math.max(minPitch, Math.min(maxPitch, pitch));
}

export function isCondensed(staff: DemoStaff): boolean {
  return STAVES[staff]!.parts.length > 1;
}

export function describeParts(parts: readonly PartKey[]): string {
  const names = parts.map((key) => PARTS.find((part) => part.key === key)!.name);
  return names.length === 2 ? `both ${names[0]} and ${names[1]}` : names.join(", ");
}

function toPitch(pitch: number) {
  const step = PITCH_STEPS[pitch % PITCH_STEPS.length]!;
  return {
    step,
    octave: Math.floor(pitch / PITCH_STEPS.length),
    ...(SHARPENED_STEPS.has(step) ? { alter: 1 } : {}),
  };
}

export function pitchLabel(pitch: number): string {
  const { step, octave, alter } = toPitch(pitch);
  return `${step}${alter ? "♯" : ""}${octave}`;
}

export function barNumber(measure: number): number {
  return FIRST_BAR_NUMBER + measure;
}

export function noteEntryStaff(staff: DemoStaff, route: CondensedRoute): DemoStaff {
  return isCondensed(staff) ? staff + route : staff;
}

export function writeNote(score: DemoScore, staff: DemoStaff, note: DemoNote): DemoScore {
  const insert = (part: readonly DemoNote[]) => [
    ...part.filter(
      (existing) =>
        existing.measure !== note.measure ||
        existing.step + existing.duration.steps <= note.step ||
        existing.step >= note.step + note.duration.steps,
    ),
    note,
  ];
  const next = { ...score };
  for (const part of STAVES[staff]!.parts) next[part] = insert(score[part]);
  return next;
}

function sameNote(a: DemoNote, b: DemoNote): boolean {
  return a.measure === b.measure && a.step === b.step && a.pitch === b.pitch && a.duration.steps === b.duration.steps;
}

export function notesOnStaff(score: DemoScore, staff: DemoStaff, measure: number): DemoNoteSelection[] {
  const { parts } = STAVES[staff]!;
  const selections: DemoNoteSelection[] = [];
  for (const part of parts) {
    for (const note of score[part]) {
      if (note.measure !== measure) continue;
      const index = selections.findIndex((entry) => sameNote(entry.note, note));
      const existing = selections[index];
      if (existing) selections[index] = { ...existing, parts: [...existing.parts, part] };
      else selections.push({ staff, note, parts: [part] });
    }
  }
  return selections;
}

export function deleteNote(score: DemoScore, selection: DemoNoteSelection): DemoScore {
  const next = { ...score };
  for (const part of selection.parts) next[part] = score[part].filter((note) => !sameNote(note, selection.note));
  return next;
}

interface MnxNote {
  readonly id: string;
  readonly pitch: ReturnType<typeof toPitch>;
  readonly ties?: readonly { readonly target: string }[];
}

interface MnxEvent {
  readonly type: "event";
  readonly duration: { readonly base: DemoDuration["base"]; readonly dots?: number };
  readonly notes?: readonly MnxNote[];
  readonly rest?: Record<string, never>;
}

function mnxDuration({ base, dots }: DemoDuration): MnxEvent["duration"] {
  return dots ? { base, dots } : { base };
}

// Standard engraving practice in simple triple meter: a full-bar rest fills the
// bar, otherwise each rest stays within a single beat.
function fillRests(content: MnxEvent[], start: number, end: number): void {
  let step = start;
  while (step < end) {
    const duration = DURATIONS.find(
      (value) =>
        step % value.steps === 0 &&
        step + value.steps <= end &&
        (value.steps <= STEPS_PER_BEAT || value.steps === STEPS_PER_MEASURE),
    )!;
    content.push({ type: "event", duration: mnxDuration(duration), rest: {} });
    step += duration.steps;
  }
}

function sortedNotes(part: readonly DemoNote[]): DemoNote[] {
  return [...part].sort((a, b) => a.measure - b.measure || a.step - b.step);
}

function partMeasures(part: readonly DemoNote[], partId: string): MnxEvent[][] {
  const notes = sortedNotes(part);
  const noteId = (index: number) => `${partId}-${index}`;
  const continues = (note: DemoNote, next: DemoNote | undefined) =>
    next !== undefined &&
    next.pitch === note.pitch &&
    next.measure * STEPS_PER_MEASURE + next.step === note.measure * STEPS_PER_MEASURE + note.step + note.duration.steps;
  return Array.from({ length: MEASURE_COUNT }, (_, measure) => {
    const content: MnxEvent[] = [];
    let step = 0;
    notes.forEach((note, index) => {
      if (note.measure !== measure) return;
      fillRests(content, step, note.step);
      const tie = note.tied && continues(note, notes[index + 1]) ? { ties: [{ target: noteId(index + 1) }] } : {};
      content.push({
        type: "event",
        duration: mnxDuration(note.duration),
        notes: [{ id: noteId(index), pitch: toPitch(note.pitch), ...tie }],
      });
      step = note.step + note.duration.steps;
    });
    fillRests(content, step, STEPS_PER_MEASURE);
    return content;
  });
}

export function condensingMnx(score: DemoScore) {
  return {
    mnx: { version: 1 },
    global: {
      measures: Array.from({ length: MEASURE_COUNT }, (_, index) => ({
        ...(index === 0 ? { number: FIRST_BAR_NUMBER, time: { count: 3, unit: 4 }, key: { fifths: KEY_FIFTHS } } : {}),
        ...(index === MEASURE_COUNT - 1 ? { barline: { type: "final" } } : {}),
      })),
    },
    parts: PARTS.map(({ key, id, name, clef }) => ({
      id,
      name,
      measures: partMeasures(score[key], id).map((content, measure) => ({
        ...(measure === 0 ? { clefs: [{ clef: { sign: clef.sign, staffPosition: clef.staffPosition } }] } : {}),
        sequences: [{ content }],
      })),
    })),
    layouts: [
      {
        id: "condensing-demo",
        content: STAVES.map(({ label, parts }) => ({
          type: "staff",
          label,
          sources: parts.map((key) => ({ part: PARTS.find((part) => part.key === key)!.id })),
        })),
      },
    ],
    scores: [{ name: "Condensing demo", pages: [{ systems: [{ measure: "0", layout: "condensing-demo" }] }] }],
  };
}
