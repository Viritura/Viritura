export const DURATIONS = [
  { base: "whole", label: "Whole", steps: 16, glyph: "\uECA2" },
  { base: "half", label: "Half", steps: 8, glyph: "\uECA3" },
  { base: "quarter", label: "Quarter", steps: 4, glyph: "\uECA5" },
  { base: "eighth", label: "Eighth", steps: 2, glyph: "\uECA7" },
  { base: "16th", label: "16th", steps: 1, glyph: "\uECA9" },
] as const;

export type DemoDuration = (typeof DURATIONS)[number];

export const STAFF_LABELS = ["Condensed", "Flute 1", "Flute 2"] as const;
export type DemoStaff = 0 | 1 | 2;

export const CONDENSING_ROUTES = [
  { staff: 0, label: "a 2", target: "both flutes" },
  { staff: 1, label: "1.", target: STAFF_LABELS[1] },
  { staff: 2, label: "2.", target: STAFF_LABELS[2] },
] as const;

const PART_IDS = ["flute-1", "flute-2"] as const;
const PITCH_STEPS = ["C", "D", "E", "F", "G", "A", "B"] as const;
export const STEPS_PER_BEAT = 4;
export const STEPS_PER_MEASURE = 4 * STEPS_PER_BEAT;
const MIN_PITCH = 28; // C4
const MAX_PITCH = 40; // A5
export const MIDDLE_LINE_PITCH = 34; // B4 in treble clef

export interface DemoNote {
  readonly measure: number;
  readonly step: number;
  readonly pitch: number;
  readonly duration: DemoDuration;
}

export interface DemoScore {
  readonly flute1: readonly DemoNote[];
  readonly flute2: readonly DemoNote[];
}

export interface DemoNoteSelection {
  readonly staff: DemoStaff;
  readonly note: DemoNote;
  readonly parts: readonly (keyof DemoScore)[];
}

const openingNotes: readonly DemoNote[] = [32, 33, 34, 32].map((pitch, beat) => ({
  measure: 0,
  step: beat * STEPS_PER_BEAT,
  pitch,
  duration: DURATIONS[2],
}));

export const INITIAL_SCORE: DemoScore = { flute1: openingNotes, flute2: openingNotes };

export function snapStep(step: number, duration: DemoDuration): number {
  return Math.max(0, Math.min(STEPS_PER_MEASURE - duration.steps, Math.round(step / duration.steps) * duration.steps));
}

export function clampPitch(pitch: number): number {
  return Math.max(MIN_PITCH, Math.min(MAX_PITCH, pitch));
}

function toPitch(pitch: number) {
  return { step: PITCH_STEPS[pitch % PITCH_STEPS.length]!, octave: Math.floor(pitch / PITCH_STEPS.length) };
}

export function pitchLabel(pitch: number): string {
  const { step, octave } = toPitch(pitch);
  return `${step}${octave}`;
}

export function noteEntryStaff(staff: DemoStaff, condensedRoute: DemoStaff): DemoStaff {
  return staff === 0 ? condensedRoute : staff;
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
  return {
    flute1: staff === 2 ? score.flute1 : insert(score.flute1),
    flute2: staff === 1 ? score.flute2 : insert(score.flute2),
  };
}

function sameNote(a: DemoNote, b: DemoNote): boolean {
  return a.measure === b.measure && a.step === b.step && a.pitch === b.pitch && a.duration.base === b.duration.base;
}

export function notesOnStaff(score: DemoScore, staff: DemoStaff, measure: number): DemoNoteSelection[] {
  const parts: readonly (keyof DemoScore)[] = staff === 0 ? ["flute1", "flute2"] : [staff === 1 ? "flute1" : "flute2"];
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
  const remove = (part: keyof DemoScore) =>
    selection.parts.includes(part) ? score[part].filter((note) => !sameNote(note, selection.note)) : score[part];
  return { flute1: remove("flute1"), flute2: remove("flute2") };
}

interface MnxEvent {
  readonly type: "event";
  readonly duration: { readonly base: DemoDuration["base"] };
  readonly notes?: readonly { readonly pitch: ReturnType<typeof toPitch> }[];
  readonly rest?: Record<string, never>;
}

function fillRests(content: MnxEvent[], start: number, end: number): void {
  let step = start;
  while (step < end) {
    const duration = DURATIONS.find((value) => step % value.steps === 0 && step + value.steps <= end)!;
    content.push({ type: "event", duration: { base: duration.base }, rest: {} });
    step += duration.steps;
  }
}

function measureContent(part: readonly DemoNote[], measure: number): MnxEvent[] {
  const content: MnxEvent[] = [];
  let step = 0;
  const notes = part.filter((note) => note.measure === measure).sort((a, b) => a.step - b.step);
  for (const note of notes) {
    fillRests(content, step, note.step);
    content.push({
      type: "event",
      duration: { base: note.duration.base },
      notes: [{ pitch: toPitch(note.pitch) }],
    });
    step = note.step + note.duration.steps;
  }
  fillRests(content, step, STEPS_PER_MEASURE);
  return content;
}

export function condensingMnx(score: DemoScore) {
  return {
    mnx: { version: 1 },
    global: { measures: [{ time: { count: 4, unit: 4 } }, { barline: { type: "final" } }] },
    parts: [score.flute1, score.flute2].map((notes, index) => ({
      id: PART_IDS[index],
      name: STAFF_LABELS[index + 1],
      measures: [
        {
          clefs: [{ clef: { sign: "G", staffPosition: -2 } }],
          sequences: [{ content: measureContent(notes, 0) }],
        },
        { sequences: [{ content: measureContent(notes, 1) }] },
      ],
    })),
    layouts: [
      {
        id: "condensing-demo",
        content: [PART_IDS, [PART_IDS[0]], [PART_IDS[1]]].map((parts, index) => ({
          type: "staff",
          label: STAFF_LABELS[index],
          sources: parts.map((part) => ({ part })),
        })),
      },
    ],
    scores: [{ name: "Condensing demo", pages: [{ systems: [{ measure: "0", layout: "condensing-demo" }] }] }],
  };
}
