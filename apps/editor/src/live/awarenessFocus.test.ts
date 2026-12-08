import { describe, expect, it } from "vitest";
import { chooseAwarenessFocus } from "./awarenessFocus";

const viewport = {
  measureIndex: 20,
  visibleMeasureIndices: [18, 19, 20, 21],
  visibleCursorStaffs: [
    { measureIndex: 19, partIndex: 0, staffIndex: 0, staffCount: 2 },
    { measureIndex: 20, partIndex: 0, staffIndex: 0, staffCount: 1 },
  ],
};

describe("chooseAwarenessFocus", () => {
  it("broadcasts the note-input cursor while its measure is visible", () => {
    expect(
      chooseAwarenessFocus({
        noteInputActive: true,
        cursorMeasureIndex: 19,
        cursorPartIndex: 0,
        cursorStaffIndex: 0,
        viewport,
      }),
    ).toEqual({
      measureIndex: 19,
      source: "cursor",
    });
  });

  it("switches to the viewport once the user scrolls away from the cursor", () => {
    expect(
      chooseAwarenessFocus({
        noteInputActive: true,
        cursorMeasureIndex: 3,
        cursorPartIndex: 0,
        cursorStaffIndex: 0,
        viewport,
      }),
    ).toEqual({
      measureIndex: 20,
      source: "viewport",
    });
  });

  it("uses the viewport when the cursor's staff is off screen but another staff in its measure is visible", () => {
    expect(
      chooseAwarenessFocus({
        noteInputActive: true,
        cursorMeasureIndex: 19,
        cursorPartIndex: 0,
        cursorStaffIndex: 1,
        viewport,
      }),
    ).toEqual({ measureIndex: 20, source: "viewport" });
  });

  it("uses the last available staff when the cursor staff index exceeds the part's staff count", () => {
    expect(
      chooseAwarenessFocus({
        noteInputActive: true,
        cursorMeasureIndex: 20,
        cursorPartIndex: 0,
        cursorStaffIndex: 1,
        viewport,
      }),
    ).toEqual({ measureIndex: 20, source: "cursor" });
  });

  it("uses the viewport outside note input", () => {
    expect(
      chooseAwarenessFocus({
        noteInputActive: false,
        cursorMeasureIndex: 19,
        cursorPartIndex: 0,
        cursorStaffIndex: 0,
        viewport,
      }),
    ).toEqual({
      measureIndex: 20,
      source: "viewport",
    });
  });

  it("keeps the cursor before the canvas has reported a viewport", () => {
    expect(
      chooseAwarenessFocus({
        noteInputActive: true,
        cursorMeasureIndex: 3,
        cursorPartIndex: 0,
        cursorStaffIndex: 0,
        viewport: null,
      }),
    ).toEqual({
      measureIndex: 3,
      source: "cursor",
    });
  });
});
