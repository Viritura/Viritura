import { describe, expect, it } from "vitest";
import type { Score } from "@viritura/core";
import {
  getAnnotationOffset,
  isMovableAnnotationId,
  resetAnnotationPlacementInScore,
  setAnnotationAvoidCollisionsInScore,
  setAnnotationOffsetAxisInScore,
  setAnnotationOffsetInScore,
} from "../annotationOffsetMutations";

describe("system-text placement mutations", () => {
  it("supports manual offsets and collision intent by stable system-text ID", () => {
    const score: Score = {
      mnx: { version: 1 },
      global: {
        measures: [
          {
            systemText: [{ id: "note-1", text: [{ text: "See note" }], position: { fraction: [0, 1] } }],
          },
        ],
      },
      parts: [],
    };
    const id = "m0/systemText/note-1";

    expect(isMovableAnnotationId(id)).toBe(true);
    expect(getAnnotationOffset(score, id)).toEqual([0, 0]);
    const positioned = setAnnotationOffsetAxisInScore(score, id, 0, 2.5);
    const pinned = setAnnotationAvoidCollisionsInScore(positioned, id, false);
    expect(pinned.global.measures[0]!.systemText![0]).toMatchObject({
      manualOffset: [2.5, 0],
      avoidCollisions: false,
    });

    const reset = resetAnnotationPlacementInScore(pinned, id);
    expect(reset.global.measures[0]!.systemText![0]).not.toHaveProperty("manualOffset");
    expect(reset.global.measures[0]!.systemText![0]).not.toHaveProperty("avoidCollisions");
  });
});

describe("harp-pedal placement mutations", () => {
  it("drags, pins, edits, and resets a score-wide harp-pedal ID without changing its tuning", () => {
    const score: Score = {
      mnx: { version: 1 },
      global: { measures: [{}] },
      parts: [
        {
          id: "harp",
          measures: [
            {
              sequences: [],
              harpPedals: [
                {
                  id: "hp",
                  position: { fraction: [0, 1] },
                  tuning: { D: 0, C: 0, B: 0, E: 0, F: 0, G: 0, A: 0 },
                },
              ],
            },
          ],
        },
      ],
    };
    const id = "harpPedal/hp";
    expect(isMovableAnnotationId(id)).toBe(true);
    expect(isMovableAnnotationId("harpPedal/")).toBe(false);
    expect(getAnnotationOffset(score, id)).toEqual([0, 0]);
    expect(getAnnotationOffset(score, "harpPedal/missing")).toBeNull();
    const dragged = setAnnotationOffsetInScore(score, id, [0.5, -0.25]);
    const again = setAnnotationOffsetInScore(dragged, id, [0.25, 0.5]);
    expect(getAnnotationOffset(again, id)).toEqual([0.75, 0.25]);
    const edited = setAnnotationOffsetAxisInScore(again, id, 1, 1);
    expect(edited.parts[0]!.measures[0]!.harpPedals![0]).toMatchObject({
      manualOffset: [0.75, 1],
      avoidCollisions: false,
      tuning: score.parts[0]!.measures[0]!.harpPedals![0]!.tuning,
    });
    const reset = resetAnnotationPlacementInScore(edited, id);
    expect(getAnnotationOffset(reset, id)).toEqual([0, 0]);
    expect(reset.parts[0]!.measures[0]!.harpPedals![0]).not.toHaveProperty("avoidCollisions");
    expect(score.parts[0]!.measures[0]!.harpPedals![0]).not.toHaveProperty("manualOffset");
  });
});
