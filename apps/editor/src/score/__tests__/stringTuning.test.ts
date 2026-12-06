import { describe, expect, it } from "vitest";
import type { Part, Score } from "@viritura/core";
import {
  applyStringTuning,
  assignChordStrings,
  assignTablatureStrings,
  canEditStringTuning,
  getStringTuningPreset,
  matchStringTuningPreset,
  partStringTuning,
  stepTuningPitch,
  tuningPitchLabel,
} from "../tablature";

const STANDARD = [64, 59, 55, 50, 45, 40];

function guitarScore(notes: Part["measures"][number]["sequences"][number]["content"]): Score {
  return {
    global: { measures: [{}] },
    parts: [
      {
        id: "gtr",
        name: "Guitar",
        _x: { viritura: { instrumentId: "pluck.guitar" } },
        measures: [{ sequences: [{ content: notes }] }],
      },
    ],
  } as unknown as Score;
}

describe("assignChordStrings", () => {
  it("places single notes at the lowest fret", () => {
    expect(assignChordStrings([40], STANDARD)).toEqual([6]);
    expect(assignChordStrings([59], STANDARD)).toEqual([2]);
  });

  it("puts each chord note on its own string in a compact shape", () => {
    // Open C major: C3 E3 G3 C4 E4.
    expect(assignChordStrings([48, 52, 55, 60, 64], STANDARD)).toEqual([5, 4, 3, 2, 1]);
  });

  it("avoids occupied strings and leaves unreachable pitches unassigned", () => {
    expect(assignChordStrings([64], STANDARD, new Set([1]))).toEqual([2]);
    expect(assignChordStrings([30], STANDARD)).toEqual([null]);
  });

  it("places large unisons without exploring equivalent string permutations", () => {
    expect(assignChordStrings(Array(9).fill(64), Array(9).fill(64))).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9]);
  });
});

describe("assignTablatureStrings", () => {
  it("uses the tuning active at each event onset", () => {
    const part = {
      id: "gtr",
      measures: [
        {
          stringConfigs: [
            { config: { strings: [{ pitch: { step: "E", octave: 4 } }] } },
            {
              position: { fraction: [3, 8] },
              config: { strings: [{ pitch: { step: "G", octave: 4 } }] },
            },
          ],
          sequences: [
            {
              content: [
                {
                  type: "event",
                  id: "before",
                  duration: { base: "quarter" },
                  notes: [{ id: "before-note", pitch: { step: "E", octave: 4 } }],
                },
                {
                  type: "tuplet",
                  inner: { duration: { base: "eighth" }, multiple: 3 },
                  outer: { duration: { base: "quarter" }, multiple: 1 },
                  content: [
                    {
                      type: "event",
                      id: "early-tuplet",
                      duration: { base: "eighth" },
                      notes: [{ id: "early-note", pitch: { step: "E", octave: 4 } }],
                    },
                    {
                      type: "event",
                      id: "middle-tuplet",
                      duration: { base: "eighth" },
                      notes: [{ id: "middle-note", pitch: { step: "E", octave: 4 } }],
                    },
                    {
                      type: "event",
                      id: "late-tuplet",
                      duration: { base: "eighth" },
                      notes: [{ id: "late-note", pitch: { step: "G", octave: 4 } }],
                    },
                  ],
                },
                {
                  type: "event",
                  id: "after",
                  duration: { base: "quarter" },
                  notes: [{ id: "after-note", pitch: { step: "E", octave: 4 } }],
                },
                {
                  type: "event",
                  id: "retuned",
                  duration: { base: "quarter" },
                  notes: [{ id: "retuned-note", pitch: { step: "G", octave: 4 } }],
                },
              ],
            },
          ],
        },
      ],
    } as unknown as Part;

    expect(assignTablatureStrings(part)).toBe(5);
    const events = part.measures[0]!.sequences[0]!.content;
    expect(events[0]).toMatchObject({ notes: [{ tab: { string: 1 } }] });
    expect(events[1]).toMatchObject({
      content: [
        { notes: [{ tab: { string: 1 } }] },
        { notes: [{ tab: { string: 1 } }] },
        { notes: [{ tab: { string: 1 } }] },
      ],
    });
    const unchanged = events[2];
    expect(unchanged?.type).toBe("event");
    if (unchanged?.type === "event") expect(unchanged.notes?.[0]?.tab).toBeUndefined();
    expect(events[3]).toMatchObject({ notes: [{ tab: { string: 1 } }] });
  });
});

describe("applyStringTuning", () => {
  it("writes the opening tuning and assigns strings to untabbed notes", () => {
    const score = guitarScore([
      {
        type: "event",
        id: "e1",
        duration: { base: "quarter" },
        notes: [{ id: "n1", pitch: { step: "A", octave: 2 } }],
      },
      {
        type: "event",
        id: "e2",
        duration: { base: "quarter" },
        notes: [{ id: "n2", pitch: { step: "E", octave: 4 }, tab: { string: 2, fret: 5 } }],
      },
    ]);
    const strings = getStringTuningPreset("guitar-drop-d")!.strings;
    const next = applyStringTuning(score, 0, { strings, assignStrings: true });
    expect(partStringTuning(next.parts[0])).toEqual(strings);
    const content = next.parts[0]!.measures[0]!.sequences[0]!.content;
    expect(content[0]).toMatchObject({ notes: [{ tab: { string: 5 } }] });
    expect(content[1]).toMatchObject({ notes: [{ tab: { string: 2, fret: 5 } }] });
    expect(score.parts[0]!.measures[0]!.stringConfigs).toBeUndefined();
  });

  it("removes every tuning when strings is null", () => {
    const tuned = applyStringTuning(guitarScore([]), 0, {
      strings: getStringTuningPreset("bass-4")!.strings,
      assignStrings: false,
    });
    expect(partStringTuning(tuned.parts[0])).not.toBeNull();
    const cleared = applyStringTuning(tuned, 0, { strings: null, assignStrings: false });
    expect(partStringTuning(cleared.parts[0])).toBeNull();
  });
});

describe("tuning helpers", () => {
  it("offers tuning for fretted catalog instruments and tuned parts only", () => {
    const score = guitarScore([]);
    expect(canEditStringTuning(score.parts[0])).toBe(true);
    const flute = { ...score.parts[0]!, _x: { viritura: { instrumentId: "wind.flutes.flute" } } };
    expect(canEditStringTuning(flute)).toBe(false);
  });

  it("spells retuned strings by direction and matches presets by sound", () => {
    expect(tuningPitchLabel(stepTuningPitch({ step: "E", octave: 2 }, -1))).toBe("E♭2");
    expect(tuningPitchLabel(stepTuningPitch({ step: "F", octave: 2 }, 1))).toBe("F♯2");
    const enharmonic = getStringTuningPreset("guitar-half-step-down")!.strings.map((p) =>
      stepTuningPitch(stepTuningPitch(p, -1), 1),
    );
    expect(matchStringTuningPreset(enharmonic)).toBe("guitar-half-step-down");
  });
});
