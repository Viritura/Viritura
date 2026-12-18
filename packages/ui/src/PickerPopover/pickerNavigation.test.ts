import { describe, expect, it } from "vitest";
import { nextPickerFocus } from "./pickerNavigation";

describe("nextPickerFocus", () => {
  it("moves between the search field and the option list", () => {
    expect(nextPickerFocus("ArrowDown", null, 3, true)).toBe(0);
    expect(nextPickerFocus("ArrowDown", 2, 3, true)).toBe(2);
    expect(nextPickerFocus("ArrowUp", 0, 3, true)).toBe("search");
    expect(nextPickerFocus("ArrowUp", 0, 3, false)).toBe(0);
    expect(nextPickerFocus("ArrowUp", 2, 3, true)).toBe(1);
  });

  it("leaves Home and End to the search caret", () => {
    expect(nextPickerFocus("Home", null, 3, true)).toBeNull();
    expect(nextPickerFocus("End", 0, 3, true)).toBe(2);
    expect(nextPickerFocus("ArrowDown", null, 0, true)).toBeNull();
  });
});
