import { describe, expect, it } from "vitest";
import type { RenderCommand } from "@viritura/renderer";
import { DIFF_INK_COLORS, paintNotationInk } from "./notationInk";

interface Call {
  name: string;
  args: unknown[];
  strokeStyle: unknown;
  fillStyle: unknown;
}

/** A 2D context stand-in that records each drawing call with the styles active at the time. */
function recordingContext(): { ctx: CanvasRenderingContext2D; calls: Call[] } {
  const calls: Call[] = [];
  const state: Record<string | symbol, unknown> = {};
  const ctx = new Proxy(state, {
    get(target, key) {
      if (key in target) return target[key];
      return (...args: unknown[]) => {
        calls.push({ name: String(key), args, strokeStyle: target.strokeStyle, fillStyle: target.fillStyle });
      };
    },
    set(target, key, value) {
      target[key] = value;
      return true;
    },
  });
  return { ctx: ctx as unknown as CanvasRenderingContext2D, calls };
}

const stem: RenderCommand = { type: "DrawLine", x1: 20, x2: 20, y1: 20, y2: 40, width: 1, color: "#000000" };
const beam: RenderCommand = {
  type: "DrawPolygon",
  points: [
    [10, 19],
    [40, 19],
    [40, 22],
    [10, 22],
  ],
  color: "#000000",
};

describe("paintNotationInk", () => {
  it("halos changed notation like an editor selection before re-inking it in the diff colour", () => {
    const { ctx, calls } = recordingContext();
    paintNotationInk(ctx, [{ command: stem }], "modified");
    const strokes = calls.filter(({ name }) => name === "stroke");
    const halo = DIFF_INK_COLORS.modified + "80";
    expect(strokes[0]?.strokeStyle).toBe(halo);
    expect(strokes.at(-1)?.strokeStyle).toBe(DIFF_INK_COLORS.modified);
  });

  it("keeps a broken beam's halo inside the changed span while leaving room above and below it", () => {
    const { ctx, calls } = recordingContext();
    paintNotationInk(ctx, [{ command: beam, clip: [19.5, 30.5] }], "original");
    const clip = calls.findIndex(({ name }) => name === "clip");
    const rect = calls.filter(({ name }) => name === "rect").at(-1);
    expect(rect?.args[0]).toBe(19.5);
    expect(rect?.args[2]).toBe(11);
    expect(Number(rect?.args[1])).toBeLessThan(19 - 5);
    const haloStroke = calls.findIndex(
      ({ name, strokeStyle }) => name === "stroke" && strokeStyle === DIFF_INK_COLORS.original + "80",
    );
    expect(clip).toBeGreaterThanOrEqual(0);
    expect(haloStroke).toBeGreaterThan(clip);
  });

  it("uses colours that hold 4.5:1 contrast on white paper", () => {
    const luminance = (hex: string) => {
      const [r, g, b] = [1, 3, 5].map((i) => {
        const c = parseInt(hex.slice(i, i + 2), 16) / 255;
        return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
      });
      return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
    };
    for (const color of Object.values(DIFF_INK_COLORS)) {
      expect(1.05 / (luminance(color) + 0.05)).toBeGreaterThanOrEqual(4.5);
    }
  });
});
