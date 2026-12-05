import { describe, expect, it } from "vitest";
import { parseMnx } from "../mnx";
import { serializeMnx } from "../mnx/serializer";

const scoreWithNoteMarkings = {
  mnx: { version: 1 },
  global: { measures: [{ id: "m0" }] },
  parts: [
    {
      id: "p0",
      name: "Trumpet",
      measures: [
        {
          sequences: [
            {
              content: [
                {
                  type: "event",
                  id: "ev0",
                  duration: { base: "quarter" },
                  notes: [
                    { id: "n0", pitch: { step: "C", octave: 4 }, markings: { slideIn: { type: "scoop", id: "s0" } } },
                    {
                      id: "n1",
                      pitch: { step: "E", octave: 4 },
                      markings: {
                        slideIn: { type: "plop", _c: "upward approach" },
                        slideOut: { type: "falloff", _x: { custom: { retained: true } } },
                      },
                    },
                    { id: "n2", pitch: { step: "G", octave: 4 }, markings: { slideOut: { type: "doit" } } },
                  ],
                },
              ],
            },
          ],
        },
      ],
    },
  ],
};

describe("MNX note markings", () => {
  it("promotes, serializes and reopens note-scoped markings without moving them to the chord", () => {
    const score = parseMnx(scoreWithNoteMarkings);
    const event = score.parts[0]!.measures[0]!.sequences[0]!.content[0]!;
    expect(event.type).toBe("event");
    if (event.type !== "event") throw new Error("Expected event");

    expect(event.markings).toBeUndefined();
    expect(event.notes?.map((note) => note.markings)).toEqual([
      { slideIn: { type: "scoop", id: "s0" } },
      {
        slideIn: { type: "plop", _c: "upward approach" },
        slideOut: { type: "falloff", _x: { custom: { retained: true } } },
      },
      { slideOut: { type: "doit" } },
    ]);

    const serialized = serializeMnx(score);
    expect(serialized.parts[0]?.measures[0]?.sequences[0]?.content[0]).toMatchObject({
      notes: scoreWithNoteMarkings.parts[0]!.measures[0]!.sequences[0]!.content[0]!.notes,
    });
    expect(parseMnx(serialized)).toEqual(score);
  });

  it("rejects invalid slide types at the validated boundary", () => {
    const invalid = structuredClone(scoreWithNoteMarkings);
    invalid.parts[0]!.measures[0]!.sequences[0]!.content[0]!.notes[0]!.markings!.slideIn!.type = "glissando";
    expect(() => parseMnx(invalid)).toThrow(/must be equal to one of the allowed values/);
  });

  it.each([
    ["native", { markings: { slideOut: { type: "falloff" } } }, /unrecognized property 'slideOut'/],
    [
      "Viritura extension",
      { _x: { viritura: { markings: { slideOut: { type: "falloff" } } } } },
      /Viritura extensions are not supported at this MNX object location/,
    ],
  ])("rejects %s slide markings on drum hits", (_location, markings, expectedError) => {
    const kitNote = { kitComponent: "snare", ...markings };
    const drumScore = {
      mnx: { version: 1 },
      global: { measures: [{ id: "m0" }], sounds: { snare: { midiNumber: 38 } } },
      parts: [
        {
          id: "p0",
          kit: { snare: { sound: "snare", staffPosition: 0 } },
          measures: [{ sequences: [{ content: [{ id: "ev0", duration: { base: "quarter" }, kitNotes: [kitNote] }] }] }],
        },
      ],
    };
    expect(() => parseMnx(drumScore)).toThrow(expectedError);
  });

  it("round-trips note, kit-note, dotted-rest, and full-measure-rest enclosures", () => {
    const enclosure = { symbol: "brackets", id: "outer", _c: "editorial", _x: { other: { value: 1 } } };
    const inner = { symbol: "parentheses", id: "inner", _c: "courtesy" };
    const source = {
      mnx: { version: 1, support: { useAccidentalDisplay: true } },
      global: { measures: [{}, {}, {}] },
      parts: [
        {
          kit: { cymbal: { staffPosition: 4, notehead: { shape: "x" } } },
          measures: [
            {
              sequences: [
                {
                  content: [
                    {
                      duration: { base: "quarter", dots: 1 },
                      notes: [
                        {
                          pitch: { step: "F", octave: 4, alter: 1 },
                          accidentalDisplay: { show: true, enclosure: inner },
                          markings: { enclosure, id: "marks", _c: "note" },
                        },
                        { pitch: { step: "C", octave: 5 } },
                      ],
                    },
                    { duration: { base: "eighth", dots: 2 }, rest: { markings: { enclosure: inner, _c: "rest" } } },
                  ],
                },
              ],
            },
            {
              sequences: [
                {
                  content: [
                    { duration: { base: "whole" }, kitNotes: [{ kitComponent: "cymbal", markings: { enclosure } }] },
                  ],
                },
              ],
            },
            {
              sequences: [
                {
                  content: [],
                  fullMeasure: {
                    visualDuration: { base: "whole" },
                    markings: { enclosure: inner, id: "full-marks" },
                  },
                },
              ],
            },
          ],
        },
      ],
    };
    const score = parseMnx(source);
    const measures = serializeMnx(score).parts[0]!.measures;
    expect(measures[0]!.sequences[0]!.content[0]).toMatchObject(
      source.parts[0]!.measures[0]!.sequences[0]!.content[0]!,
    );
    expect(measures[0]!.sequences[0]!.content[1]).toMatchObject(
      source.parts[0]!.measures[0]!.sequences[0]!.content[1]!,
    );
    expect(measures[1]!.sequences[0]!.content[0]).toMatchObject(
      source.parts[0]!.measures[1]!.sequences[0]!.content[0]!,
    );
    expect(measures[2]!.sequences[0]!.fullMeasure?.markings).toEqual({ enclosure: inner, id: "full-marks" });
    expect(parseMnx(serializeMnx(score))).toEqual(score);
  });

  it("rejects an invalid enclosure symbol at the validated boundary", () => {
    const invalid = structuredClone(scoreWithNoteMarkings);
    const markings: Record<string, unknown> =
      invalid.parts[0]!.measures[0]!.sequences[0]!.content[0]!.notes[0]!.markings!;
    markings["enclosure"] = { symbol: "circle" };
    expect(() => parseMnx(invalid)).toThrow(/must be equal to one of the allowed values/);
  });
});
