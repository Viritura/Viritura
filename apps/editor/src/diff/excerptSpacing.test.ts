import { describe, expect, it } from "vitest";
import type { MeasureBounds } from "@viritura/renderer";
import { justifiedContentWidth } from "./excerptSpacing";

const bound = (index: number, width: number, multimeasureRestCount?: number) =>
  ({ index, staffIndex: 0, systemIndex: 0, x: 0, width, prefixWidth: 0, multimeasureRestCount }) as MeasureBounds;

describe("excerpt spacing", () => {
  it("leaves the excerpt at its page width when a measure has no single justified width", () => {
    expect(justifiedContentWidth([bound(0, 100), bound(1, 120)], [0, 1])).toBe(220);
    expect(justifiedContentWidth([bound(0, 100)], [0, 1])).toBeUndefined();
    expect(justifiedContentWidth([bound(0, 100), bound(1, 240, 3)], [0, 1])).toBeUndefined();
  });
});
