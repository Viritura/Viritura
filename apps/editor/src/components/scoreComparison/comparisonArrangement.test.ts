import { describe, expect, it } from "vitest";
import { preferredArrangement } from "./comparisonArrangement";

describe("comparison arrangement", () => {
  it("stacks an excerpt that would be too small in half the width", () => {
    expect(preferredArrangement(1400, 400, 0.3)).toBe("side");
    expect(preferredArrangement(1400, 1700, 0.3)).toBe("stacked");
    expect(preferredArrangement(0, 1700, 0.3)).toBe("side");
  });
});
