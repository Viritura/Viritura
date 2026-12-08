import { describe, expect, it } from "vitest";
import { layoutArgs } from "../layoutRequest";

describe("reader layout overrides", () => {
  it("passes direct distances and the fill threshold to the engine", () => {
    const result = layoutArgs("{}", {
      pageWidth: 500,
      spatium: 10,
      pageSetup: {
        height: 1000,
        margins: { top: 50, right: 50, bottom: 50, left: 50 },
      },
      verticalJustifyThreshold: 0.65,
      continuousVertical: true,
      spacing: {
        quarterNote: 4,
        staves: 8,
        systems: 12,
        systemInkClearance: 2,
        intraStaffClearance: 3,
      },
    });
    expect(JSON.parse(result.pageSetupJson!)).toMatchObject({
      page_height: 100,
      vertical_justify_threshold: 0.65,
      continuous_vertical: true,
      quarter_note_space: 4,
      staff_spacing: 8,
      system_spacing: 12,
      system_ink_clearance: 2,
      intra_staff_clearance: 3,
    });
  });

  it("rejects out-of-range or non-finite overrides", () => {
    expect(() => layoutArgs("{}", { pageWidth: 100, verticalJustifyThreshold: 1.01 })).toThrow(RangeError);
    expect(() => layoutArgs("{}", { pageWidth: 100, spacing: { systems: -1 } })).toThrow(RangeError);
    expect(() => layoutArgs("{}", { pageWidth: 100, spacing: { quarterNote: NaN } })).toThrow(RangeError);
  });

  it("allows a threshold override without overriding page geometry", () => {
    const result = layoutArgs("{}", { pageWidth: 100, verticalJustifyThreshold: 1 });
    expect(JSON.parse(result.pageSetupJson!)).toEqual({ vertical_justify_threshold: 1 });
    expect(layoutArgs("{}", { pageWidth: 100 }).pageSetupJson).toBeUndefined();
  });

  it("requests continuous vertical packing without finite page geometry", () => {
    const result = layoutArgs("{}", { pageWidth: 400, continuousVertical: true });
    expect(JSON.parse(result.pageSetupJson!)).toEqual({ continuous_vertical: true });
  });
});
