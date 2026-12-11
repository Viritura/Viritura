import { describe, expect, it } from "vitest";
import {
  textContentFromPlain,
  type MultiNoteTremolo,
  type NoteEvent,
  type Score,
  type SequenceContent,
} from "@viritura/core";
import { generateTimeline } from "../timeline";

function note(id: string, tremolo = false): NoteEvent {
  return {
    type: "event",
    id,
    duration: { base: "quarter" },
    notes: [{ pitch: { step: "A", octave: 4 } }],
    ...(tremolo ? { markings: { tremolo: { marks: 3 } } } : {}),
  };
}

function fixture(content: SequenceContent[]): Score {
  return {
    mnx: { version: 1 },
    global: { measures: [{ time: { count: 4, unit: 4 }, tempos: [{ bpm: 120, value: { base: "quarter" } }] }] },
    parts: [{ name: "Violin", measures: [{ sequences: [{ content }] }] }],
  };
}

function multi(overrides: Partial<MultiNoteTremolo> = {}): MultiNoteTremolo {
  return {
    type: "tremolo",
    content: [note("a"), note("b")],
    marks: 3,
    outer: { duration: { base: "half" }, multiple: 2 },
    ...overrides,
  };
}

describe("tremolo playback", () => {
  it.each([false, true])("restores normal strings before the next attack (humanize=%s)", (humanizeTiming) => {
    const score = fixture([note("trem", true), note("ordinary"), note("trem2", true), note("ordinary2")]);
    const timeline = generateTimeline(score, { partPrograms: [40], humanizeTiming });
    let program = 40;
    const sounding: number[] = [];
    for (const event of timeline.events) {
      if (event.type === "programChange") program = event.program!;
      if (event.type === "noteOn") sounding.push(program);
      expect(event.time).toBeGreaterThanOrEqual(0);
    }
    expect(sounding).toEqual([44, 40, 44, 40]);
  });

  it.each([false, true])("does not overwrite a following pizzicato direction (humanize=%s)", (humanizeTiming) => {
    const score = fixture([note("trem", true), note("pizz"), note("pizz2"), note("pizz3")]);
    score.parts[0]!.measures[0]!.expressions = [
      {
        text: textContentFromPlain("pizz."),
        position: { fraction: [1, 4] },
      },
    ];
    const timeline = generateTimeline(score, { partPrograms: [40], humanizeTiming });
    let program = 40;
    const sounding: number[] = [];
    for (const event of timeline.events) {
      if (event.type === "programChange") program = event.program!;
      if (event.type === "noteOn") sounding.push(program);
    }
    expect(sounding).toEqual([44, 45, 45, 45]);
  });

  it("keeps consecutive tremolos on the tremolo patch", () => {
    const timeline = generateTimeline(fixture([note("a", true), note("b", true), note("c")]), {
      partPrograms: [40],
      humanizeTiming: false,
    });
    expect(
      timeline.events.filter((event) => event.type === "programChange").map((event) => [event.time, event.program]),
    ).toEqual([
      [0, 44],
      [1, 40],
    ]);
  });

  it("does not apply one voice's temporary patch to another voice", () => {
    const score = fixture([note("trem", true), note("ordinary")]);
    score.parts[0]!.measures[0]!.sequences[0]!.voice = "upper";
    score.parts[0]!.measures[0]!.sequences.push({
      voice: "lower",
      content: [note("other"), note("other2")],
    });
    const timeline = generateTimeline(score, { partPrograms: [40], humanizeTiming: false });
    const programs = new Map<string | undefined, number>();
    const attacks = new Map<string | undefined, number>();
    for (const event of timeline.events) {
      if (event.type === "programChange") programs.set(event.playbackLaneId, event.program!);
      if (event.type === "noteOn") attacks.set(event.scoreEventId, programs.get(event.playbackLaneId) ?? 40);
    }
    expect([...attacks]).toEqual([
      ["trem", 44],
      ["other", 40],
      ["ordinary", 40],
      ["other2", 40],
    ]);
  });

  it.each([
    { tremolo: multi(), count: 32, beats: 4 },
    { tremolo: multi({ marks: 2, outer: { duration: { base: "quarter" }, multiple: 2 } }), count: 8, beats: 2 },
    { tremolo: multi({ individualDuration: { base: "eighth" } }), count: 8, beats: 4 },
  ])("alternates $count attacks across $beats beats", ({ tremolo, count, beats }) => {
    const timeline = generateTimeline(fixture([tremolo]), { partPrograms: [73], humanizeTiming: false });
    const attacks = timeline.events.filter((event) => event.type === "noteOn");
    expect(attacks).toHaveLength(count);
    attacks.forEach((event, index) => {
      expect(event.scoreEventId).toBe(index % 2 === 0 ? "a" : "b");
      expect(event.scoreBeat).toBeCloseTo((index * beats) / count, 10);
      expect(event.scoreDurationBeats).toBeCloseTo(beats / count, 10);
    });
  });

  it("scales the repetition duration with a surrounding tuplet", () => {
    const timeline = generateTimeline(
      fixture([
        {
          type: "tuplet",
          outer: { duration: { base: "half" }, multiple: 2 },
          inner: { duration: { base: "half" }, multiple: 3 },
          content: [multi()],
        },
      ]),
      { partPrograms: [73], humanizeTiming: false },
    );
    const attacks = timeline.events.filter((event) => event.type === "noteOn");
    expect(attacks).toHaveLength(32);
    expect(attacks[1]!.scoreBeat).toBeCloseTo(1 / 12, 10);
    expect(attacks.at(-1)!.scoreDurationBeats).toBeCloseTo(1 / 12, 10);
  });

  it("clips the last repetition without changing the requested note value", () => {
    const timeline = generateTimeline(
      fixture([
        multi({
          outer: { duration: { base: "eighth" }, multiple: 2 },
          individualDuration: { base: "eighth", dots: 1 },
        }),
      ]),
      { partPrograms: [73], humanizeTiming: false },
    );
    const attacks = timeline.events.filter((event) => event.type === "noteOn");
    expect(attacks.map((event) => [event.scoreBeat, event.scoreDurationBeats])).toEqual([
      [0, 0.75],
      [0.75, 0.25],
    ]);
  });
});
