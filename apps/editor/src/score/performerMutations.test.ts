import { describe, expect, it } from "vitest";
import type { Part, Score } from "@viritura/core";
import {
  addPerformerPart,
  removePerformerChangeAtBar,
  removePerformerPart,
  restMeasure,
  setPerformerPartAtBar,
} from "./performerMutations";

const note = (step: "C" | "D" | "E" | "F") => ({
  sequences: [
    {
      content: [
        {
          type: "event" as const,
          id: `e-${step}`,
          duration: { base: "whole" as const },
          notes: [{ pitch: { step, octave: 5 as const } }],
        },
      ],
    },
  ],
});

function flute(): Score {
  return {
    mnx: { version: 1 },
    global: { measures: [{ id: "m1" }, { id: "m2" }, { id: "m3" }, { id: "m4" }] },
    parts: [
      {
        id: "fl",
        name: "Flute",
        measures: [
          { ...note("C"), clefs: [{ clef: { sign: "G", staffPosition: -2 } }] },
          note("D"),
          note("E"),
          note("F"),
        ],
      },
    ],
    layouts: [{ id: "full", content: [{ type: "staff", sources: [{ part: "fl" }] }] }],
  };
}

const piccolo: Part = { id: "picc", name: "Piccolo", measures: Array.from({ length: 4 }, () => restMeasure({})) };

const stepsOf = (score: Score, id: string) =>
  score.parts
    .find((part) => part.id === id)!
    .measures.map((measure) => {
      const event = measure.sequences[0]?.content[0];
      return event && "notes" in event ? event.notes?.[0]?.pitch.step : "-";
    });

describe("performer mutations", () => {
  it("adds a doubling beside its host and switches with the range's content", () => {
    const doubled = addPerformerPart(flute(), "fl", piccolo);
    expect(doubled.performers).toEqual([{ parts: ["fl", "picc"] }]);
    expect(doubled.layouts?.[0]?.content[0]).toMatchObject({ sources: [{ part: "fl" }, { part: "picc" }] });

    const switched = setPerformerPartAtBar(doubled, "fl", 2, "picc");
    expect(switched.performers?.[0]?.instrumentChanges).toEqual([
      { part: "fl", location: { measure: "m1", position: { fraction: [0, 1] } } },
      { part: "picc", location: { measure: "m3", position: { fraction: [0, 1] } } },
    ]);
    expect(stepsOf(switched, "fl")).toEqual(["C", "D", "-", "-"]);
    expect(stepsOf(switched, "picc")).toEqual(["-", "-", "E", "F"]);

    const back = setPerformerPartAtBar(switched, "picc", 3, "fl");
    expect(stepsOf(back, "fl")).toEqual(["C", "D", "-", "F"]);
    expect(back.performers?.[0]?.instrumentChanges).toHaveLength(3);

    const removed = removePerformerChangeAtBar(back, "fl", 2);
    expect(stepsOf(removed, "fl")).toEqual(["C", "D", "E", "F"]);
    expect(removed.performers).toEqual([{ parts: ["fl", "picc"] }]);
  });

  it("returns a removed doubling's music to the part that resumes", () => {
    const switched = setPerformerPartAtBar(addPerformerPart(flute(), "fl", piccolo), "fl", 1, "picc");
    const removed = removePerformerPart(switched, "picc");
    expect(removed.parts.map((part) => part.id)).toEqual(["fl"]);
    expect(removed.performers).toBeUndefined();
    expect(removed.layouts?.[0]?.content[0]).toMatchObject({ sources: [{ part: "fl" }] });
    expect(stepsOf(removed, "fl")).toEqual(["C", "D", "E", "F"]);
  });

  it("keeps clefs with each part", () => {
    const switched = setPerformerPartAtBar(addPerformerPart(flute(), "fl", piccolo), "fl", 0, "picc");
    expect(switched.parts[0]!.measures[0]!.clefs).toHaveLength(1);
    expect(stepsOf(switched, "picc")).toEqual(["C", "D", "E", "F"]);
    expect(switched.performers?.[0]?.instrumentChanges).toBeUndefined();
  });
});
