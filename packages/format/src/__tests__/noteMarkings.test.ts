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

  it("stores drum-hit slides in the kit-note vendor extension", () => {
    const kitNote = { kitComponent: "snare", _x: { viritura: { markings: { slideOut: { type: "falloff" } } } } };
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
    const score = parseMnx(drumScore);
    const event = score.parts[0]!.measures[0]!.sequences[0]!.content[0]!;
    if (event.type !== "event") throw new Error("Expected event");
    expect(event.kitNotes).toEqual([{ kitComponent: "snare", markings: { slideOut: { type: "falloff" } } }]);

    const serialized = serializeMnx(score);
    expect(serialized.parts[0]?.measures[0]?.sequences[0]?.content[0]).toMatchObject({ kitNotes: [kitNote] });
    expect(parseMnx(serialized)).toEqual(score);

    kitNote._x.viritura.markings.slideOut.type = "glissando";
    expect(() => parseMnx(drumScore)).toThrow(/must be equal to one of the allowed values/);
  });
});
