import { describe, expect, it } from "vitest";
import { chooseAwarenessFocus } from "./awarenessFocus";

const viewport = { measureIndex: 20, visibleMeasureIndices: [18, 19, 20, 21] };

describe("chooseAwarenessFocus", () => {
  it("broadcasts the note-input cursor while its measure is visible", () => {
    expect(chooseAwarenessFocus({ noteInputActive: true, cursorMeasureIndex: 19, viewport })).toEqual({
      measureIndex: 19,
      source: "cursor",
    });
  });

  it("switches to the viewport once the user scrolls away from the cursor", () => {
    expect(chooseAwarenessFocus({ noteInputActive: true, cursorMeasureIndex: 3, viewport })).toEqual({
      measureIndex: 20,
      source: "viewport",
    });
  });

  it("uses the viewport outside note input", () => {
    expect(chooseAwarenessFocus({ noteInputActive: false, cursorMeasureIndex: 19, viewport })).toEqual({
      measureIndex: 20,
      source: "viewport",
    });
  });

  it("keeps the cursor before the canvas has reported a viewport", () => {
    expect(chooseAwarenessFocus({ noteInputActive: true, cursorMeasureIndex: 3, viewport: null })).toEqual({
      measureIndex: 3,
      source: "cursor",
    });
  });
});
