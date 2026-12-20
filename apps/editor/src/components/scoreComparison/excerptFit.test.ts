import { describe, expect, it } from "vitest";
import type { DisplayList } from "@viritura/renderer";
import { fitRegionToWidth } from "../../viewport";
import { excerptRegion, excerptZoomLimits } from "./excerptFit";

const staff = (y: number) => ({ type: "DrawLine" as const, x1: 200, x2: 2300, y1: y, y2: y, width: 0, color: "#000" });

describe("excerpt fit", () => {
  it("fits a tall orchestral system to the pane width and scrolls it instead of shrinking to the height", () => {
    const system: DisplayList = {
      width: 2520,
      height: 5775,
      commands: [
        { type: "DrawText", x: 190, y: 440, text: "Flute", size: 20, color: "#000", font: "serif" },
        {
          type: "DrawText",
          x: 1260,
          y: 222,
          text: "Symphony No. 5",
          size: 40,
          color: "#000",
          font: "serif",
          align: "center",
        },
        staff(430),
        staff(5595),
      ],
      measureBounds: [
        {
          index: 0,
          partIndex: 0,
          partId: "p0",
          staffIndex: 0,
          x: 300,
          width: 1000,
          y: 430,
          height: 84,
          prefixWidth: 90,
          totalBeats: 4,
          beatAnchors: [],
        },
        {
          index: 1,
          partIndex: 0,
          partId: "p0",
          staffIndex: 0,
          x: 1300,
          width: 1040,
          y: 430,
          height: 84,
          prefixWidth: 0,
          totalBeats: 4,
          beatAnchors: [],
        },
      ],
    } as unknown as DisplayList;
    const region = excerptRegion([system, null], 20)!;
    expect(region).toEqual({ left: 170, right: 2360, top: 400, bottom: 5615 });

    const limits = excerptZoomLimits(21, 0.315);
    const fitted = fitRegionToWidth(region, 400, 300, limits.min, limits.max);
    expect(fitted.zoom).toBeCloseTo(limits.min);
    expect(fitted).toMatchObject({ scrollX: 170, scrollY: 400 });

    const wide = fitRegionToWidth(region, 1200, 300, limits.min, limits.max);
    expect(wide.zoom).toBeCloseTo(1200 / 2190);
    expect(wide).toMatchObject({ scrollX: 170, scrollY: 400 });
  });

  it("centres a short excerpt and caps the zoom so one measure is not blown up", () => {
    const fitted = fitRegionToWidth({ left: 100, right: 300, top: 50, bottom: 150 }, 1200, 600, 0.2, 0.6);
    expect(fitted.zoom).toBe(0.6);
    expect(fitted.scrollX).toBeCloseTo(100 - (1200 / 0.6 - 200) / 2);
    expect(fitted.scrollY).toBeCloseTo(50 - (600 / 0.6 - 100) / 2);
  });
});
