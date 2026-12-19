import fixtureSource from "../../../../mnx/fixtures/notation/trevi-low-brass.mnx?raw";
import {
  BASE_STEPS,
  DURATIONS,
  PARTS,
  PITCH_STEPS,
  STEPS_PER_BEAT,
  type DemoDuration,
  type DemoNote,
  type DemoScore,
  type DurationBase,
  type PartKey,
  type TupletSpec,
} from "./scoreModel";

type MnxValue = Readonly<Record<string, unknown>>;

interface FixtureDuration {
  readonly base: DurationBase;
  readonly dots?: number;
}

interface FixtureTupletSide extends MnxValue {
  readonly duration: FixtureDuration;
  readonly multiple: number;
}

interface FixtureEvent {
  readonly type: "event" | "tuplet";
  readonly id?: string;
  readonly duration?: FixtureDuration;
  readonly rest?: object;
  readonly notes?: readonly {
    readonly pitch: { readonly step: (typeof PITCH_STEPS)[number]; readonly octave: number; readonly alter?: number };
    readonly ties?: readonly object[];
    readonly accidentalDisplay?: MnxValue;
  }[];
  readonly markings?: MnxValue;
  readonly slurs?: readonly MnxValue[];
  readonly inner?: FixtureTupletSide;
  readonly outer?: FixtureTupletSide;
  readonly content?: readonly FixtureEvent[];
}

export interface FixtureMeasure {
  readonly clefs?: readonly MnxValue[];
  readonly dynamics?: readonly MnxValue[];
  readonly sequences: readonly { readonly content: readonly FixtureEvent[] }[];
}

interface FixtureGlobalMeasure extends MnxValue {
  readonly number: number;
  readonly time?: { readonly count: number; readonly unit: number };
  readonly key?: { readonly fifths: number };
}

interface Fixture {
  readonly global: { readonly measures: readonly FixtureGlobalMeasure[] };
  readonly parts: readonly { readonly id: string; readonly measures: readonly FixtureMeasure[] }[];
}

export interface ExcerptMeasure {
  readonly number: number;
  /** Written length in ticks (shorter than the meter for the pickup). */
  readonly steps: number;
  /** Length implied by the time signature. */
  readonly meterSteps: number;
  readonly fifths: number;
}

// Respighi, The Fountains of Rome, III, low brass from the pickup to rehearsal 11
// through the downbeat of rehearsal 14 (Ricordi, 1918).
const FIXTURE = JSON.parse(fixtureSource) as Fixture;

export const GLOBAL_MEASURES = FIXTURE.global.measures;

export function fixtureMeasures(partId: string): readonly FixtureMeasure[] {
  return FIXTURE.parts.find(({ id }) => id === partId)!.measures;
}

function durationOf({ base, dots = 0 }: FixtureDuration, scale: number): DemoDuration {
  const steps = BASE_STEPS[base] * (dots ? 1.5 : 1) * scale;
  const known = DURATIONS.find((option) => option.base === base && option.dots === dots && option.steps === steps);
  if (known) return known;
  const name = base === "16th" ? "16th" : base;
  const label = scale !== 1 ? `Triplet ${name}` : `${dots ? "Dotted " : ""}${name}`;
  return { base, dots: dots ? 1 : 0, label: label[0]!.toUpperCase() + label.slice(1), steps };
}

function sideSteps({ duration, multiple }: FixtureTupletSide): number {
  return BASE_STEPS[duration.base] * multiple;
}

function partNotes(measures: readonly FixtureMeasure[]): { notes: DemoNote[]; lengths: number[] } {
  const notes: DemoNote[] = [];
  const lengths = measures.map((source, measure) => {
    let step = 0;
    const add = (event: FixtureEvent, scale: number, tuplet?: TupletSpec) => {
      const duration = durationOf(event.duration!, scale);
      const note = event.notes?.[0];
      if (note) {
        const { step: letter, octave, alter } = note.pitch;
        notes.push({
          measure,
          step,
          pitch: octave * PITCH_STEPS.length + PITCH_STEPS.indexOf(letter),
          duration,
          ...(alter ? { alter } : {}),
          ...(note.ties?.length ? { tied: true } : {}),
          ...(tuplet ? { tuplet } : {}),
          ...(note.accidentalDisplay ? { accidentalDisplay: note.accidentalDisplay } : {}),
          ...(event.markings ? { markings: event.markings } : {}),
          ...(event.id ? { eventId: event.id } : {}),
          ...(event.slurs ? { slurs: event.slurs } : {}),
        });
      } else {
        notes.push({ measure, step, pitch: 0, duration, rest: true, ...(tuplet ? { tuplet } : {}) });
      }
      step += duration.steps;
    };
    for (const event of source.sequences[0]?.content ?? []) {
      if (event.type !== "tuplet") {
        add(event, 1);
        continue;
      }
      const { inner, outer, content = [] } = event;
      const end = step + sideSteps(outer!);
      const tuplet: TupletSpec = { start: step, end, inner: inner!, outer: outer! };
      for (const member of content) add(member, sideSteps(outer!) / sideSteps(inner!), tuplet);
      step = end;
    }
    return step;
  });
  return { notes, lengths };
}

const parsed = PARTS.map(({ id }) => partNotes(fixtureMeasures(id)));

const notesFor = (key: PartKey) => parsed[PARTS.findIndex((part) => part.key === key)]!.notes;

export const INITIAL_SCORE: DemoScore = {
  trombone1: notesFor("trombone1"),
  trombone2: notesFor("trombone2"),
  bassTrombone: notesFor("bassTrombone"),
  tuba: notesFor("tuba"),
};

let fifths = 0;
let meterSteps = 3 * STEPS_PER_BEAT;
export const MEASURES: readonly ExcerptMeasure[] = GLOBAL_MEASURES.map((measure, index) => {
  fifths = measure.key?.fifths ?? fifths;
  if (measure.time) meterSteps = (measure.time.count * 4 * STEPS_PER_BEAT) / measure.time.unit;
  const written = Math.max(...parsed.map(({ lengths }) => lengths[index] ?? 0));
  return { number: measure.number, steps: written || meterSteps, meterSteps, fifths };
});
