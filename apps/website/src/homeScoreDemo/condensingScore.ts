import {
  DURATIONS,
  PARTS,
  PITCH_STEPS,
  RULER_STEP,
  STAVES,
  STEPS_PER_BEAT,
  withDot,
  type DemoDuration,
  type DemoNote,
  type DemoNoteSelection,
  type DemoScore,
  type DemoStaff,
  type CondensedRoute,
  type PartKey,
} from "./scoreModel";
import { GLOBAL_MEASURES, INITIAL_SCORE, MEASURES, fixtureMeasures } from "./treviExcerpt";

export * from "./scoreModel";
export { INITIAL_SCORE, MEASURES };

const SHARP_ORDER = "FCGDAEB";
const FLAT_ORDER = "BEADGCF";

export function measureSteps(measure: number): number {
  return MEASURES[measure]!.steps;
}

export function barLabel(measure: number): string {
  const { number } = MEASURES[measure]!;
  return number === 0 ? "the pickup" : `bar ${number}`;
}

export function beatLabel(step: number): string {
  return `beat ${Number((1 + step / STEPS_PER_BEAT).toFixed(2))}`;
}

export function fits(duration: DemoDuration, measure: number): boolean {
  return duration.steps <= measureSteps(measure);
}

export function snapStep(step: number, duration: DemoDuration, measure: number): number {
  const last = measureSteps(measure) - duration.steps;
  return Math.max(0, Math.min(last, Math.round(step / RULER_STEP) * RULER_STEP));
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

/** The alteration the key signature in force applies to a pitch. */
export function keyAlter(measure: number, pitch: number): number {
  const { fifths } = MEASURES[measure]!;
  const letter = PITCH_STEPS[pitch % PITCH_STEPS.length]!;
  if (fifths > 0) return SHARP_ORDER.slice(0, fifths).includes(letter) ? 1 : 0;
  return FLAT_ORDER.slice(0, -fifths).includes(letter) ? -1 : 0;
}

export function newNote(measure: number, step: number, pitch: number, duration: DemoDuration): DemoNote {
  const alter = keyAlter(measure, pitch);
  return { measure, step, pitch, duration, ...(alter ? { alter } : {}) };
}

function toPitch({ pitch, alter }: Pick<DemoNote, "pitch" | "alter">) {
  return {
    step: PITCH_STEPS[pitch % PITCH_STEPS.length]!,
    octave: Math.floor(pitch / PITCH_STEPS.length),
    ...(alter ? { alter } : {}),
  };
}

export function pitchLabel(pitch: number, alter = 0): string {
  const { step, octave } = toPitch({ pitch });
  return `${step}${alter > 0 ? "♯" : alter < 0 ? "♭" : ""}${octave}`;
}

export function noteEntryStaff(staff: DemoStaff, route: CondensedRoute): DemoStaff {
  return isCondensed(staff) ? staff + route : staff;
}

function inTuplet(note: DemoNote, measure: number, start: number): boolean {
  return note.measure === measure && note.tuplet?.start === start;
}

export function writeNote(score: DemoScore, staff: DemoStaff, note: DemoNote): DemoScore {
  const overlaps = (existing: DemoNote) =>
    existing.measure === note.measure &&
    existing.step < note.step + note.duration.steps &&
    existing.step + existing.duration.steps > note.step;
  const next = { ...score };
  for (const part of STAVES[staff]!.parts) {
    // A tuplet cannot be partly overwritten, so a new note replaces the whole group.
    const tuplets = new Set(score[part].filter(overlaps).flatMap(({ tuplet }) => (tuplet ? [tuplet.start] : [])));
    next[part] = [
      ...score[part].filter(
        (existing) => !overlaps(existing) && ![...tuplets].some((start) => inTuplet(existing, note.measure, start)),
      ),
      note,
    ];
  }
  return next;
}

function sameNote(a: DemoNote, b: DemoNote): boolean {
  return (
    !a.rest &&
    !b.rest &&
    a.measure === b.measure &&
    a.step === b.step &&
    a.pitch === b.pitch &&
    (a.alter ?? 0) === (b.alter ?? 0) &&
    a.duration.steps === b.duration.steps
  );
}

export function notesOnStaff(score: DemoScore, staff: DemoStaff, measure: number): DemoNoteSelection[] {
  const selections: DemoNoteSelection[] = [];
  for (const part of STAVES[staff]!.parts) {
    for (const note of score[part]) {
      if (note.measure !== measure || note.rest) continue;
      const index = selections.findIndex((entry) => sameNote(entry.note, note));
      const existing = selections[index];
      if (existing) selections[index] = { ...existing, parts: [...existing.parts, part] };
      else selections.push({ staff, note, parts: [part] });
    }
  }
  return selections;
}

function withoutNote(notes: readonly DemoNote[], target: DemoNote): DemoNote[] {
  const { tuplet, measure, step, pitch, duration } = target;
  if (!tuplet) return notes.filter((note) => note !== target);
  // Keep the tuplet's rhythm with a rest unless no notes remain in it.
  const rested = notes.map((note) => (note === target ? { measure, step, pitch, duration, rest: true, tuplet } : note));
  return rested.some((note) => inTuplet(note, measure, tuplet.start) && !note.rest)
    ? rested
    : rested.filter((note) => !inTuplet(note, measure, tuplet.start));
}

export function deleteNote(score: DemoScore, selection: DemoNoteSelection): DemoScore {
  const next = { ...score };
  for (const part of selection.parts) {
    const target = score[part].find((note) => sameNote(note, selection.note));
    if (target) next[part] = withoutNote(score[part], target);
  }
  return next;
}

interface MnxEvent {
  readonly type: "event";
  readonly duration: { readonly base: DemoDuration["base"] | "32nd"; readonly dots?: number };
  readonly [key: string]: unknown;
}

interface MnxTuplet {
  readonly type: "tuplet";
  readonly inner: unknown;
  readonly outer: unknown;
  readonly content: readonly MnxEvent[];
}

function mnxDuration({ base, dots }: MnxEvent["duration"]): MnxEvent["duration"] {
  return dots ? { base, dots } : { base };
}

const REST_DURATIONS = [
  withDot(DURATIONS[0], true),
  ...DURATIONS,
  { base: "32nd", dots: 0, steps: RULER_STEP },
] as const;

// Standard engraving practice: a rest that fills the bar stands alone,
// otherwise each rest stays within a single beat.
function fillRests(content: (MnxEvent | MnxTuplet)[], start: number, end: number): void {
  let step = start;
  while (step < end) {
    const duration = REST_DURATIONS.find(
      (value) =>
        step % value.steps === 0 &&
        step + value.steps <= end &&
        (value.steps <= STEPS_PER_BEAT || (start === 0 && value.steps === end)),
    );
    if (!duration) throw new Error(`Cannot fill a rhythm gap at tick ${step} through tick ${end}.`);
    content.push({ type: "event", duration: mnxDuration(duration), rest: {} });
    step += duration.steps;
  }
}

const MEASURE_STARTS = MEASURES.reduce<number[]>(
  (starts, measure, index) => [...starts, (starts[index - 1] ?? 0) + (index ? MEASURES[index - 1]!.steps : 0)],
  [],
);

function absoluteStep(note: DemoNote): number {
  return MEASURE_STARTS[note.measure]! + note.step;
}

function partMeasures(part: readonly DemoNote[], partId: string) {
  const notes = [...part].sort((a, b) => a.measure - b.measure || a.step - b.step);
  const pitched = notes.filter((note) => !note.rest);
  const noteIds = new Map(pitched.map((note, index) => [note, `${partId}-note-${index}`]));
  const eventIds = new Set(pitched.flatMap(({ eventId }) => (eventId ? [eventId] : [])));
  const tieTarget = (note: DemoNote, index: number) => {
    const next = pitched[index + 1];
    const continues =
      next !== undefined &&
      next.pitch === note.pitch &&
      (next.alter ?? 0) === (note.alter ?? 0) &&
      absoluteStep(next) === absoluteStep(note) + note.duration.steps;
    return note.tied && continues ? noteIds.get(next) : undefined;
  };
  const eventFor = (note: DemoNote): MnxEvent => {
    if (note.rest) return { type: "event", duration: mnxDuration(note.duration), rest: {} };
    const target = tieTarget(note, pitched.indexOf(note));
    const slurs = note.slurs?.filter(({ target: end }) => typeof end === "string" && eventIds.has(end));
    return {
      type: "event",
      ...(note.eventId ? { id: note.eventId } : {}),
      duration: mnxDuration(note.duration),
      notes: [
        {
          id: noteIds.get(note),
          pitch: toPitch(note),
          ...(note.accidentalDisplay ? { accidentalDisplay: note.accidentalDisplay } : {}),
          ...(target ? { ties: [{ target }] } : {}),
        },
      ],
      ...(note.markings ? { markings: note.markings } : {}),
      ...(slurs?.length ? { slurs } : {}),
    };
  };
  return MEASURES.map(({ steps, meterSteps }, measure) => {
    const inMeasure = notes.filter((note) => note.measure === measure);
    if (!inMeasure.length && steps === meterSteps) return { content: [], fullMeasure: {} };
    const content: (MnxEvent | MnxTuplet)[] = [];
    let step = 0;
    for (let index = 0; index < inMeasure.length;) {
      const note = inMeasure[index]!;
      fillRests(content, step, note.step);
      const { tuplet } = note;
      if (tuplet) {
        const members = inMeasure.filter((member) => inTuplet(member, measure, tuplet.start));
        content.push({ type: "tuplet", inner: tuplet.inner, outer: tuplet.outer, content: members.map(eventFor) });
        step = tuplet.end;
        index += members.length;
      } else {
        content.push(eventFor(note));
        step = note.step + note.duration.steps;
        index++;
      }
    }
    fillRests(content, step, steps);
    return { content };
  });
}

function keepsAuthoredOctaves(score: DemoScore, measure: number): boolean {
  // The pickup and bar 6 share rhythms and accent types. The opposite accent placement
  // is for split stems only. Keep the written part markings and let later edits condense normally.
  return (
    measure < 2 &&
    (["bassTrombone", "tuba"] as const).every((part) => {
      const current = score[part].filter((note) => note.measure === measure);
      const original = INITIAL_SCORE[part].filter((note) => note.measure === measure);
      return current.length === original.length && current.every((note, index) => note === original[index]);
    })
  );
}

export function condensingMnx(score: DemoScore) {
  return {
    mnx: { version: 1 },
    global: { measures: GLOBAL_MEASURES },
    parts: PARTS.map(({ key, id, name, instrumentName }) => {
      const source = fixtureMeasures(id);
      return {
        id,
        name: instrumentName ?? name,
        measures: partMeasures(score[key], id).map((sequence, measure) => {
          const { clefs, dynamics } = source[measure]!;
          return {
            ...(clefs ? { clefs } : {}),
            ...(dynamics ? { dynamics } : {}),
            ...(key === "bassTrombone" && keepsAuthoredOctaves(score, measure)
              ? { _x: { viritura: { condensingOverride: "amalgamate" } } }
              : {}),
            sequences: [sequence],
          };
        }),
      };
    }),
    layouts: [
      {
        id: "condensing-demo",
        content: STAVES.map(({ label, engravedLabel, parts }) => ({
          type: "staff",
          ...(engravedLabel === null ? { labelRef: { ref: "auto" } } : { label: engravedLabel ?? label }),
          sources: parts.map((key) => ({ part: PARTS.find((part) => part.key === key)!.id })),
        })),
      },
    ],
    scores: [
      {
        name: "Condensing demo",
        pages: [{ systems: [{ measure: String(GLOBAL_MEASURES[0]!.id), layout: "condensing-demo" }] }],
      },
    ],
  };
}
