import { describe, expect, it } from "vitest";
import { placeSubmenu } from "./submenuPlacement";

const viewport = { width: 1000, height: 800 };
const menu = { width: 200, height: 300 };

describe("placeSubmenu", () => {
  it("opens to the right when it fits", () => {
    expect(placeSubmenu({ left: 100, right: 300, top: 100 }, menu, viewport)).toEqual({ side: "right", top: 0 });
  });

  it("opens to the left near the right edge", () => {
    expect(placeSubmenu({ left: 700, right: 900, top: 100 }, menu, viewport).side).toBe("left");
  });

  it("stays on the roomier side when neither side fits", () => {
    expect(placeSubmenu({ left: 50, right: 900, top: 100 }, menu, { ...viewport, width: 1000 }).side).toBe("right");
  });

  it("shifts up to stay above the bottom edge without leaving the top", () => {
    expect(placeSubmenu({ left: 100, right: 300, top: 600 }, menu, viewport).top).toBe(-104);
    expect(placeSubmenu({ left: 100, right: 300, top: 50 }, { ...menu, height: 900 }, viewport).top).toBe(-46);
  });
});
