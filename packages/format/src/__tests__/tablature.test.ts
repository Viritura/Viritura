import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { parseMnx } from "../mnx/parser";
import { serializeMnx } from "../mnx/serializer";

const fixture = JSON.parse(readFileSync(resolve(__dirname, "../../../../mnx/fixtures/notation/tablature.mnx"), "utf8"));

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

  it("isolates nested tablature data at parsing and serialization boundaries", () => {
    const doc = structuredClone(fixture);
    const inputSetting = doc.parts[0].measures[0].stringConfigs[0];
    inputSetting.position = { fraction: [0, 1], _x: { test: { value: 1 } } };
    inputSetting.config._x = { test: { value: 2 } };
    inputSetting.config.strings[0]._x = { test: { value: 3 } };
    const inputTab = doc.parts[0].measures[0].sequences[0].content[0].notes[0].tab;
    inputTab._x = { test: { value: 4 } };

    const score = parseMnx(doc);
    const parsedSnapshot = structuredClone(serializeMnx(score));
    inputSetting.position._x.test.value = 11;
    inputSetting.config._x.test.value = 12;
    inputSetting.config.strings[0].pitch.octave = 9;
    inputSetting.config.strings[0]._x.test.value = 13;
    inputTab._x.test.value = 14;
    expect(serializeMnx(score)).toEqual(parsedSnapshot);

    const scoreSnapshot = structuredClone(score);
    const serialized = serializeMnx(score) as {
      parts: Array<{
        measures: Array<{
          stringConfigs: Array<{
            position: { _x: { test: { value: number } } };
            config: {
              _x: { test: { value: number } };
              strings: Array<{ pitch: { octave: number }; _x: { test: { value: number } } }>;
            };
          }>;
          sequences: Array<{ content: Array<{ notes: Array<{ tab: { _x: { test: { value: number } } } }> }> }>;
        }>;
      }>;
    };
    const outputMeasure = serialized.parts[0]!.measures[0]!;
    const outputSetting = outputMeasure.stringConfigs[0]!;
    outputSetting.position._x.test.value = 21;
    outputSetting.config._x.test.value = 22;
    outputSetting.config.strings[0]!.pitch.octave = 8;
    outputSetting.config.strings[0]!._x.test.value = 23;
    outputMeasure.sequences[0]!.content[0]!.notes[0]!.tab._x.test.value = 24;
    expect(score).toEqual(scoreSnapshot);
  });
});
