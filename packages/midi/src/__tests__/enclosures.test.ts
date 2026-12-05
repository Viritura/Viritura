import { describe, expect, it } from "vitest";
import { parseMnx } from "../../../format/src/index";
import { generatePerformanceEvents, generateTimeline } from "../index";

describe("enclosures in playback", () => {
  it("does not change notes, percussion, rest timing, or full-measure timing", () => {
    const source = {
      mnx: { version: 1 },
      global: { measures: [{ time: { count: 4, unit: 4 } }, {}], sounds: { snare: { midiNumber: 38 } } },
      parts: [
        {
          id: "piano",
          measures: [
            {
              sequences: [
                {
                  content: [
                    {
                      id: "chord",
                      duration: { base: "quarter", dots: 1 },
                      notes: [
                        {
                          id: "one",
                          pitch: { step: "C", octave: 4 },
                          markings: { enclosure: { symbol: "parentheses" } },
                        },
                        { id: "two", pitch: { step: "E", octave: 4 } },
                      ],
                    },
                    {
                      id: "rest",
                      duration: { base: "eighth", dots: 1 },
                      rest: { markings: { enclosure: { symbol: "brackets" } } },
                    },
                    { id: "after", duration: { base: "quarter" }, notes: [{ pitch: { step: "G", octave: 4 } }] },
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
                    markings: { enclosure: { symbol: "parentheses" } },
                  },
                },
              ],
            },
          ],
        },
        {
          id: "drums",
          kit: { snare: { sound: "snare", staffPosition: 0 } },
          measures: [
            {
              sequences: [
                {
                  content: [
                    {
                      id: "hit",
                      duration: { base: "quarter" },
                      kitNotes: [{ kitComponent: "snare", markings: { enclosure: { symbol: "brackets" } } }],
                    },
                  ],
                },
              ],
            },
            { sequences: [{ content: [], fullMeasure: { visualDuration: { base: "whole" } } }] },
          ],
        },
      ],
    };
    const withEnclosures = parseMnx(source);
    const withoutEnclosures = structuredClone(withEnclosures);
    const piano = withoutEnclosures.parts[0]!.measures[0]!.sequences[0]!.content;
    const hit = withoutEnclosures.parts[1]!.measures[0]!.sequences[0]!.content[0]!;
    if (piano[0]!.type !== "event" || piano[1]!.type !== "event" || hit.type !== "event")
      throw new Error("Expected note and rest events.");
    delete piano[0]!.notes![0]!.markings;
    delete piano[1]!.rest!.markings;
    delete withoutEnclosures.parts[0]!.measures[1]!.sequences[0]!.fullMeasure!.markings;
    delete hit.kitNotes![0]!.markings;
    const options = { humanizeTiming: false };
    expect(generateTimeline(withEnclosures, options).events).toEqual(
      generateTimeline(withoutEnclosures, options).events,
    );
    for (let part = 0; part < 2; part++)
      expect(generatePerformanceEvents(withEnclosures, part)).toEqual(
        generatePerformanceEvents(withoutEnclosures, part),
      );
    expect(generateTimeline(withEnclosures, options).measureStartTimes).toEqual(
      generateTimeline(withoutEnclosures, options).measureStartTimes,
    );
  });
});
