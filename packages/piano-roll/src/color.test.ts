import { afterEach, describe, expect, it, vi } from "vitest";
import { cssColorToRgba } from "./color";
import { resolveRollTheme } from "./webglRenderer/theme";

describe("piano-roll colors", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("parses the shared palette formats and rejects unsupported colors", () => {
    expect(cssColorToRgba(" #0f8 ")).toEqual([0, 1, 136 / 255, 1]);
    expect(cssColorToRgba("#ff8000")).toEqual([1, 128 / 255, 0, 1]);
    expect(cssColorToRgba("rgba(255, 128, 0, 0.5)")).toEqual([1, 128 / 255, 0, 0.5]);
    expect(cssColorToRgba("transparent")).toBeNull();
    expect(cssColorToRgba("#xyz")).toBeNull();
  });

  it("retains transparent theme colors and theme fallbacks", () => {
    vi.stubGlobal("getComputedStyle", () => ({
      getPropertyValue: (key: string) => (key === "--canvas-bg" ? " transparent " : "invalid"),
    }));
    const theme = resolveRollTheme({} as HTMLElement);
    expect(theme.canvasBg).toEqual([0, 0, 0, 0]);
    expect(theme.gridLine).toEqual([1, 1, 1, 0.06]);
  });
});
