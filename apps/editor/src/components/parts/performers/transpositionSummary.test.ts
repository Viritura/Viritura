import { describe, expect, it } from "vitest";
import { soundingIntervalSummary } from "./transpositionSummary";

describe("soundingIntervalSummary", () => {
  it.each([
    [0, 0, "Concert pitch"],
    [-12, -7, "Sounds an octave higher"],
    [-24, -14, "Sounds two octaves higher"],
    [12, 7, "Sounds an octave lower"],
    [2, 1, "Sounds a major second lower"],
    [9, 5, "Sounds a major sixth lower"],
    [7, 4, "Sounds a perfect fifth lower"],
    [3, 2, "Sounds a minor third lower"],
    [14, 8, "Sounds an octave and a major second lower"],
    [-1, 0, "Sounds an augmented unison higher"],
  ])("describes halfSteps %i, staffDistance %i", (halfSteps, staffDistance, expected) => {
    expect(soundingIntervalSummary(halfSteps, staffDistance)).toBe(expected);
  });
});
