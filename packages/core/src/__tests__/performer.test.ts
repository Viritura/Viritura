import { describe, expect, it } from "vitest";
import {
  activePerformerPart,
  isPartActiveAt,
  locateInstrumentChanges,
  removePartsFromPerformers,
  type Performer,
  type Score,
} from "../index";

const at = (measure: string, numerator = 0, denominator = 1) => ({
  measure,
  position: { fraction: [numerator, denominator] as [number, number] },
});

function score(performer: Performer): Pick<Score, "global" | "performers"> {
  return {
    global: { measures: ["m1", "m2", "m3", "m4"].map((id) => ({ id })) },
    performers: [performer],
  };
}

const doubling: Performer = {
  parts: ["fl2", "picc"],
  instrumentChanges: [
    { part: "fl2", location: at("m1") },
    { part: "picc", location: at("m3") },
    { part: "fl2", location: at("m4", 1, 2) },
  ],
};

describe("performers", () => {
  it("resolves the active part at each position, including mid-measure changes", () => {
    const source = score(doubling);
    expect(locateInstrumentChanges(source, doubling).map((change) => change.measureIndex)).toEqual([0, 2, 3]);
    expect(activePerformerPart(source, doubling, 1)).toBe("fl2");
    expect(activePerformerPart(source, doubling, 2)).toBe("picc");
    expect(activePerformerPart(source, doubling, 3)).toBe("picc");
    expect(activePerformerPart(source, doubling, 3, [1, 2])).toBe("fl2");
    expect(isPartActiveAt(source, "picc", 1)).toBe(false);
    expect(isPartActiveAt(source, "fl1", 1)).toBe(true);
  });

  it("drops removed parts and keeps the first change at the start of the piece", () => {
    const trio: Performer = {
      parts: ["a", "b", "c"],
      instrumentChanges: [
        { part: "a", location: at("m1") },
        { part: "b", location: at("m2") },
        { part: "c", location: at("m3") },
        { part: "b", location: at("m4") },
      ],
    };
    expect(removePartsFromPerformers([trio], new Set(["a"]))).toEqual([
      {
        parts: ["b", "c"],
        instrumentChanges: [
          { part: "b", location: at("m1") },
          { part: "c", location: at("m3") },
          { part: "b", location: at("m4") },
        ],
      },
    ]);
    expect(removePartsFromPerformers([doubling], new Set(["picc"]))).toBeUndefined();
  });
});
