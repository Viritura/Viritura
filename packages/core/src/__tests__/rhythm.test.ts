import { describe, expect, it } from "vitest";
import { reduceFraction, tupletTimeScale } from "../index";

describe("tupletTimeScale", () => {
  it("scales dotted inner and outer quantities", () => {
    expect(
      tupletTimeScale({
        inner: { multiple: 2, duration: { base: "eighth", dots: 1 } },
        outer: { multiple: 1, duration: { base: "quarter" } },
      }),
    ).toBeCloseTo(2 / 3);
  });

  it("leaves contents unscaled when the inner quantity has no time", () => {
    expect(
      tupletTimeScale({
        inner: { multiple: 0, duration: { base: "eighth" } },
        outer: { multiple: 2, duration: { base: "eighth" } },
      }),
    ).toBe(1);
  });
});

describe("reduceFraction", () => {
  it("moves the sign onto the numerator", () => {
    expect(reduceFraction(6, -8)).toEqual([-3, 4]);
  });

  it("reduces zero numerators and zero denominators to zero", () => {
    expect(reduceFraction(0, 1024)).toEqual([0, 1]);
    expect(reduceFraction(3, 0)).toEqual([0, 1]);
  });
});
