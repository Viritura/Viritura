import { describe, expect, it } from "vitest";
import { compareStaffChangePositions, layoutSourcesAtPosition } from "../model/staffChanges";
import type { Score } from "../model/score";

describe("staff-change positions", () => {
  it("compares fractions exactly and orders grace notes before their principal note", () => {
    expect(
      compareStaffChangePositions(
        { fraction: [9007199254740991, 9007199254740990] },
        { fraction: [9007199254740990, 9007199254740989] },
      ),
    ).toBeLessThan(0);
    const position = (graceIndex?: number) => ({
      fraction: [1, 4] as [number, number],
      ...(graceIndex === undefined ? {} : { graceIndex }),
    });
    const positions = [position(), position(2), position(1), position(0)];
    for (let index = 1; index < positions.length; index += 1) {
      expect(compareStaffChangePositions(positions[index - 1]!, positions[index]!)).toBeLessThan(0);
    }
  });

  it("resolves concurrent ranges, grace starts, reversion, and system boundaries", () => {
    const score: Score = {
      mnx: { version: 1 },
      global: { measures: [{ id: "m0" }, { id: "m1" }] },
      parts: [],
      layouts: [
        {
          id: "L",
          content: [
            { type: "staff", id: "upper", sources: [{ part: "a" }] },
            { type: "staff", id: "lower", sources: [{ part: "b" }] },
          ],
        },
      ],
      scores: [
        {
          layout: "L",
          pages: [
            {
              systems: [
                {
                  measure: "m0",
                  staffChanges: [
                    {
                      staff: "upper",
                      start: { measure: "m0", position: { fraction: [1, 4], graceIndex: 2 } },
                      end: { measure: "m0", position: { fraction: [1, 2] } },
                      sources: [{ part: "c" }],
                    },
                    {
                      staff: "upper",
                      start: { measure: "m0", position: { fraction: [1, 2] } },
                      end: { measure: "m0", position: { fraction: [3, 4] } },
                      sources: [{ part: "d" }],
                    },
                    {
                      staff: "lower",
                      start: { measure: "m0", position: { fraction: [1, 2] } },
                      sources: [{ part: "c" }],
                    },
                  ],
                },
                { measure: "m1" },
              ],
            },
          ],
        },
      ],
    };
    const sources = (measure: number, position: { fraction: [number, number]; graceIndex?: number }) =>
      layoutSourcesAtPosition(score, 0, measure, position).map((staff) => staff.map((source) => source.part));

    expect(sources(0, { fraction: [1, 4] })).toEqual([["a"], ["b"]]);
    expect(sources(0, { fraction: [1, 4], graceIndex: 3 })).toEqual([["a"], ["b"]]);
    expect(sources(0, { fraction: [1, 4], graceIndex: 2 })).toEqual([["c"], ["b"]]);
    expect(sources(0, { fraction: [1, 4], graceIndex: 0 })).toEqual([["c"], ["b"]]);
    expect(sources(0, { fraction: [1, 2] })).toEqual([["d"], ["c"]]);
    expect(sources(0, { fraction: [3, 4] })).toEqual([["a"], ["c"]]);
    expect(sources(1, { fraction: [0, 1] })).toEqual([["a"], ["b"]]);
  });
});
