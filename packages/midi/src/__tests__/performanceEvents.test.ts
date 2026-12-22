import { describe, expect, it } from "vitest";
import {
  createDynamicGroup,
  textContentFromPlain,
  type DynamicValue,
  type Markings,
  type NoteEvent,
  type Score,
} from "@viritura/core";
import { generatePerformanceEvents, type PerformanceEvent } from "../performanceEvents";
import { derivedTechnique } from "../playbackIntent";

type Step = "C" | "D" | "E" | "F" | "G" | "A" | "B";

type NoteOnEvent = Extract<PerformanceEvent, { kind: "noteOn" }>;
type NoteOffEvent = Extract<PerformanceEvent, { kind: "noteOff" }>;
type DynamicsEvent = Extract<PerformanceEvent, { kind: "dynamics" }>;
type TechniqueEvent = Extract<PerformanceEvent, { kind: "technique" }>;

interface NoteSpec {
  step?: Step;
  octave?: number;
  id?: string;
  eventId?: string;
  base?: "quarter" | "half" | "whole" | "eighth";
  dots?: number;
  markings?: Markings;
  tieTo?: string;
}

interface MeasureSpec {
  notes: NoteSpec[];
  expressions?: { text: string; beat: number }[];
  dynamics?: { value: DynamicValue; beat: number }[];
}

function note(spec: NoteSpec): NoteEvent {
  return {
    type: "event",
    id: spec.eventId,
    duration: { base: spec.base ?? "quarter", ...(spec.dots ? { dots: spec.dots } : {}) },
    notes: [
      {
        id: spec.id,
        pitch: { step: spec.step ?? "C", octave: spec.octave ?? 4 },
        ...(spec.tieTo ? { ties: [{ target: spec.tieTo }] } : {}),
      },
    ],
    ...(spec.markings ? { markings: spec.markings } : {}),
  };
}

function expr(text: string, beat: number) {
  return { text: textContentFromPlain(text), position: { fraction: [beat, 4] as [number, number] } };
}

function dyn(value: DynamicValue, beat: number) {
  return createDynamicGroup(value, { fraction: [beat, 4] }, `dyn-${value}-${beat}`);
}

function buildScore(measures: MeasureSpec[]): Score {
  return {
    mnx: { version: 1 },
    global: {
      measures: measures.map(() => ({
        time: { count: 4, unit: 4 },
        tempos: [{ bpm: 120, value: { base: "quarter" } } as never],
      })),
    },
    parts: [
      {
        id: "vln",
        name: "Violin",
        measures: measures.map((measure) => ({
          sequences: [{ content: measure.notes.map(note) }],
          ...(measure.expressions ? { expressions: measure.expressions.map((e) => expr(e.text, e.beat)) } : {}),
          ...(measure.dynamics ? { dynamics: measure.dynamics.map((d) => dyn(d.value, d.beat)) } : {}),
        })),
      } as never,
    ],
  };
}

function noteOns(events: readonly PerformanceEvent[]): NoteOnEvent[] {
  return events.filter((event): event is NoteOnEvent => event.kind === "noteOn");
}

function noteOffs(events: readonly PerformanceEvent[]): NoteOffEvent[] {
  return events.filter((event): event is NoteOffEvent => event.kind === "noteOff");
}

function dynamics(events: readonly PerformanceEvent[]): DynamicsEvent[] {
  return events.filter((event): event is DynamicsEvent => event.kind === "dynamics");
}

function techniques(events: readonly PerformanceEvent[]): TechniqueEvent[] {
  return events.filter((event): event is TechniqueEvent => event.kind === "technique");
}

describe("generatePerformanceEvents", () => {
  it.each([1, -1, 2, -2])("plays MNX encoded pitches unchanged under ottava %i", (value) => {
    const source = buildScore([
      {
        notes: [
          { octave: 6, id: "shifted" },
          { octave: 4, id: "unshifted" },
        ],
      },
      {
        notes: [
          { octave: 3, id: "final" },
          { octave: 4, id: "after" },
        ],
      },
    ]);
    source.global.measures[0]!.id = "m1";
    source.global.measures[1]!.id = "m2";
    source.parts[0]!.measures[0]!.ottavas = [
      { value, position: { fraction: [0, 1] }, end: { measure: "m2", position: { fraction: [0, 1] } } },
    ];
    expect(noteOns(generatePerformanceEvents(source, 0)).map((event) => event.note.pitch)).toEqual([84, 60, 48, 60]);
  });

  it("emits sorted reset, noteOn, and noteOff events for a simple two-note score", () => {
    const events = generatePerformanceEvents(
      buildScore([
        {
          notes: [
            { step: "C", octave: 4, id: "n1" },
            { step: "D", octave: 4, id: "n2" },
          ],
        },
      ]),
      0,
    );

    expect(events[0]).toEqual({ kind: "reset", time: 0 });
    expect(noteOns(events)).toHaveLength(2);
    expect(noteOffs(events)).toHaveLength(2);
    expect(noteOns(events)[0]!.note).toMatchObject({ id: "n1", pitch: 60, startTime: 0, duration: 0.5 });
    expect(noteOns(events)[1]!.note).toMatchObject({ id: "n2", pitch: 62, startTime: 0.5, duration: 0.5 });
    expect(events.map((event) => event.time)).toEqual([...events.map((event) => event.time)].sort((a, b) => a - b));
  });

  it("maps staccato articulations onto performance notes", () => {
    const events = generatePerformanceEvents(buildScore([{ notes: [{ id: "stacc", markings: { staccato: {} } }] }]), 0);

    expect(noteOns(events)[0]!.note.articulations.staccato).toBe(true);
  });

  it("marks notes slurred into the next note as legato, excluding the slur end", () => {
    const score = buildScore([
      {
        notes: [
          { id: "a", eventId: "e1" },
          { id: "b", eventId: "e2" },
          { id: "c", eventId: "e3" },
          { id: "d", eventId: "e4" },
        ],
      },
    ]);
    const content = score.parts[0]!.measures[0]!.sequences[0]!.content as NoteEvent[];
    content[0]!.slurs = [{ target: "e3" }];

    const legato = noteOns(generatePerformanceEvents(score, 0)).map((event) => event.note.articulations.legato);

    expect(legato).toEqual([true, true, false, false]);
  });

  it("resolves how each note joins the line from slurs, repeated pitches, and short techniques", () => {
    const score = buildScore([
      {
        notes: [
          { id: "a", eventId: "e1", step: "C" },
          { id: "b", eventId: "e2", step: "D" },
          { id: "c", eventId: "e3", step: "D" },
          { id: "d", eventId: "e4", step: "E", markings: { staccato: {} } },
        ],
      },
      { notes: [{ id: "rest-follow", eventId: "e5", base: "half" }] },
    ]);
    const content = score.parts[0]!.measures[0]!.sequences[0]!.content as NoteEvent[];
    content[0]!.slurs = [{ target: "e3" }];
    score.parts[0]!.measures[1]!.sequences[0]!.content.unshift({
      type: "event",
      duration: { base: "half" },
      rest: {},
    });

    const notes = noteOns(generatePerformanceEvents(score, 0)).map((event) => event.note);

    expect(notes.map((note) => [note.technique, note.connection])).toEqual([
      ["sustain", "attack"],
      ["sustain", "legato"],
      ["sustain", "rebow"],
      ["staccato", "detached"],
      ["sustain", "attack"],
    ]);
  });

  it("applies per-event playback overrides over the notation defaults", () => {
    const score = buildScore([
      {
        notes: [
          { id: "a", eventId: "e1" },
          { id: "b", eventId: "e2", step: "D", markings: { staccato: {} } },
          { id: "c", eventId: "e3", step: "E", markings: { staccato: {} } },
        ],
      },
    ]);
    const content = score.parts[0]!.measures[0]!.sequences[0]!.content as NoteEvent[];
    content[1]!.playback = { technique: "sustain", connection: "legato", legatoSpeed: "fast", offsetMs: 20 };

    const [a, b, c] = noteOns(generatePerformanceEvents(score, 0)).map((event) => event.note);

    expect(a!.technique).toBe("sustain");
    expect(b).toMatchObject({ technique: "sustain", connection: "legato", legatoSpeed: "fast" });
    expect(b!.startTime).toBeCloseTo(0.52);
    expect(b!.startTime + b!.duration).toBeCloseTo(1);
    expect(c).toMatchObject({ technique: "staccato", connection: "detached", legatoSpeed: "medium" });
  });

  it("plays fast staccato notes spiccato and accented staccato as sfz", () => {
    const [{ note }] = noteOns(generatePerformanceEvents(buildScore([{ notes: [{}] }]), 0)) as [NoteOnEvent];
    const { articulations: marks, state } = note;
    expect(derivedTechnique({ ...marks, staccato: true }, state, 0.15)).toBe("spiccato");
    expect(derivedTechnique({ ...marks, staccato: true }, state, 0.3)).toBe("staccato");
    expect(derivedTechnique({ ...marks, staccato: true, accent: true }, state, 0.15)).toBe("sfz");
    expect(derivedTechnique(marks, { ...state, pizzicato: true }, 1)).toBe("pizzicato");
  });

  it("emits pizz/arco technique changes and stamps subsequent notes with pizzicato state", () => {
    const events = generatePerformanceEvents(
      buildScore([
        {
          expressions: [
            { text: "pizz.", beat: 0 },
            { text: "arco", beat: 2 },
          ],
          notes: [{ id: "pizz-note" }, { id: "still-pizz" }, { id: "arco-note" }],
        },
      ]),
      0,
    );

    expect(techniques(events).map((event) => ({ time: event.time, pizzicato: event.state.pizzicato }))).toEqual([
      { time: 0, pizzicato: true },
      { time: 1, pizzicato: false },
    ]);
    expect(noteOns(events)[0]!.note.state.pizzicato).toBe(true);
    expect(noteOns(events)[1]!.note.state.pizzicato).toBe(true);
    expect(noteOns(events)[2]!.note.state.pizzicato).toBe(false);
  });

  it("emits con sordino technique state", () => {
    const events = generatePerformanceEvents(
      buildScore([{ expressions: [{ text: "con sord.", beat: 0 }], notes: [{ id: "muted" }] }]),
      0,
    );

    expect(techniques(events)[0]!.state.conSordino).toBe(true);
    expect(noteOns(events)[0]!.note.state.conSordino).toBe(true);
  });

  it("merges tied notes into a single sounding performance note", () => {
    const events = generatePerformanceEvents(
      buildScore([
        {
          notes: [{ id: "tie-start", tieTo: "tie-end" }, { id: "tie-end" }],
        },
      ]),
      0,
    );

    expect(noteOns(events)).toHaveLength(1);
    expect(noteOffs(events)).toHaveLength(1);
    expect(noteOns(events)[0]!.note.id).toBe("tie-start");
    expect(noteOns(events)[0]!.note.duration).toBeCloseTo(1);
  });

  it("emits normalized 0..1 dynamics events from the CC11 envelope", () => {
    const events = generatePerformanceEvents(
      buildScore([{ dynamics: [{ value: "f", beat: 0 }], notes: [{ id: "loud" }] }]),
      0,
    );
    const dynamicEvents = dynamics(events);

    expect(dynamicEvents.length).toBeGreaterThan(0);
    expect(dynamicEvents.some((event) => event.value > 0 && event.value <= 1)).toBe(true);
  });

  it("sets noteOff time to note.startTime + note.duration", () => {
    const events = generatePerformanceEvents(buildScore([{ notes: [{ id: "n1" }] }]), 0);
    const off = noteOffs(events)[0]!;

    expect(off.time).toBeCloseTo(off.note.startTime + off.note.duration);
  });

  it("scales notes, staff-scoped dynamics, and staff-scoped techniques onto the global axis", () => {
    const score: Score = {
      mnx: { version: 1 },
      global: {
        measures: [
          {
            time: { count: 2, unit: 4 },
            tempos: [{ bpm: 120, value: { base: "quarter" } } as never],
          },
        ],
      },
      parts: [
        {
          id: "keyboard.piano",
          name: "Piano",
          staves: 2,
          measures: [
            {
              staffMeters: [{ staff: 2, meter: { count: 6, unit: 8 }, synchronization: "fitMeasure" }],
              dynamics: [{ ...createDynamicGroup("f", { fraction: [3, 8] }, "staff-2-f"), staff: 2 }],
              expressions: [{ text: textContentFromPlain("pizz."), position: { fraction: [3, 8] }, staff: 2 }],
              sequences: [
                {
                  staff: 2,
                  content: [
                    note({ id: "local-a", base: "quarter", dots: 1 }),
                    note({ id: "local-b", step: "D", base: "quarter", dots: 1 }),
                  ],
                },
              ],
            },
          ],
        } as never,
      ],
    };

    const events = generatePerformanceEvents(score, 0);
    const ons = noteOns(events);
    expect(ons[1]!.time).toBeCloseTo(0.5);
    expect(ons[0]!.note.duration).toBeCloseTo(0.5);
    expect(dynamics(events).find((event) => event.value === 112 / 127)?.time).toBeCloseTo(0.5);
    expect(techniques(events)).toContainEqual(
      expect.objectContaining({ time: 0.5, state: expect.objectContaining({ pizzicato: true }) }),
    );
    expect(ons[0]!.note.state.pizzicato).toBe(false);
    expect(ons[1]!.note.state.pizzicato).toBe(true);
  });

  it("re-resolves scoped marking positions after inherited global changes and a reset", () => {
    const score: Score = {
      mnx: { version: 1 },
      global: {
        measures: [
          {
            time: { count: 2, unit: 4 },
            tempos: [{ bpm: 120, value: { base: "quarter" } } as never],
          },
          { time: { count: 4, unit: 4 } },
          { time: { count: 2, unit: 4 } },
        ],
      },
      parts: [
        {
          id: "keyboard.piano",
          name: "Piano",
          staves: 2,
          measures: [
            {
              staffMeters: [{ staff: 2, meter: { count: 6, unit: 8 }, synchronization: "fitMeasure" }],
              sequences: [],
            },
            {
              sequences: [],
              dynamics: [{ ...createDynamicGroup("f", { fraction: [3, 8] }, "inherited-f"), staff: 2 }],
              expressions: [{ text: textContentFromPlain("pizz."), position: { fraction: [3, 8] }, staff: 2 }],
            },
            {
              staffMeters: [{ staff: 2, useGlobal: true }],
              sequences: [],
              dynamics: [{ ...createDynamicGroup("p", { fraction: [1, 4] }, "reset-p"), staff: 2 }],
              expressions: [{ text: textContentFromPlain("arco"), position: { fraction: [1, 4] }, staff: 2 }],
            },
          ],
        } as never,
      ],
    };

    const events = generatePerformanceEvents(score, 0);
    const dynamicEvents = dynamics(events);
    expect(dynamicEvents.find((event) => event.value === 112 / 127)?.time).toBeCloseTo(2);
    expect(dynamicEvents.find((event) => event.value === 66 / 127)?.time).toBeCloseTo(3.5);
    expect(techniques(events).map((event) => ({ time: event.time, pizzicato: event.state.pizzicato }))).toEqual([
      { time: 2, pizzicato: true },
      { time: 3.5, pizzicato: false },
    ]);
  });
});
