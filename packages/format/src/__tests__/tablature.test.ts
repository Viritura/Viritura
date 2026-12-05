import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { parseMnx } from "../mnx/parser";
import { serializeMnx } from "../mnx/serializer";

const fixture = JSON.parse(readFileSync(resolve(__dirname, "../../fixtures/mnx/tablature.mnx"), "utf8"));

describe("native MNX tablature", () => {
  it("preserves tuning, tab frets, and the approved sounded-pitch fixture correction", () => {
    const score = parseMnx(fixture);
    const serialized = serializeMnx(score);
    expect(serialized.parts[0]?.measures[0]?.stringConfigs).toEqual(fixture.parts[0].measures[0].stringConfigs);
    for (const [index, measure] of fixture.parts[0].measures.entries()) {
      const notes = serialized.parts[0]?.measures[index]?.sequences[0]?.content;
      expect(notes).toMatchObject(
        measure.sequences[0].content.map((event: { notes: unknown[] }) => ({
          notes: event.notes.map((note) => {
            const { pitch, tab } = note as { pitch: unknown; tab: unknown };
            return { pitch, tab };
          }),
        })),
      );
    }
    expect(parseMnx(serialized)).toEqual(score);
  });

  it("round-trips omitted frets, explicit zero frets, positioned tunings, and their global attributes", () => {
    const doc = {
      mnx: { version: 1 },
      global: { measures: [{ time: { count: 4, unit: 4 } }] },
      parts: [
        {
          measures: [
            {
              stringConfigs: [
                {
                  id: "start",
                  _c: "start tuning",
                  config: {
                    id: "tuning",
                    _x: { test: { label: "alternate" } },
                    strings: [{ id: "string", pitch: { step: "D", octave: 2, alter: -1, _c: "open pitch" } }],
                  },
                },
                {
                  position: { fraction: [1, 2], id: "position", _c: "retune" },
                  config: { strings: [{ pitch: { step: "E", octave: 2 } }] },
                },
              ],
              sequences: [
                {
                  content: [
                    {
                      duration: { base: "quarter" },
                      notes: [
                        {
                          pitch: { step: "D", octave: 2 },
                          tab: { string: 1, id: "implicit", _c: "calculate", _x: { test: { value: 1 } } },
                        },
                        { pitch: { step: "D", octave: 2, alter: -1 }, tab: { string: 1, fret: 0 } },
                        { pitch: { step: "C", octave: 4 } },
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
    const score = parseMnx(doc);
    const serialized = serializeMnx(score);
    expect(serialized.parts[0]?.measures[0]?.stringConfigs).toEqual(doc.parts[0]?.measures[0]?.stringConfigs);
    expect(serialized.parts[0]?.measures[0]?.sequences[0]?.content[0]).toMatchObject({
      notes: doc.parts[0]?.measures[0]?.sequences[0]?.content[0]?.notes,
    });
    expect(parseMnx(serialized)).toEqual(score);
  });

  it("does not rewrite inconsistent imported pitches or frets", () => {
    const doc = structuredClone(fixture);
    doc.parts[0].measures[0].sequences[0].content[0].notes[0].pitch.octave = 4;
    const serialized = serializeMnx(parseMnx(doc));
    expect(serialized.parts[0]?.measures[0]?.sequences[0]?.content[0]).toMatchObject({
      notes: [{ pitch: { step: "C", octave: 4 }, tab: { string: 5, fret: 3 } }],
    });
  });
});
