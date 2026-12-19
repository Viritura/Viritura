import { describe, expect, it, vi } from "vitest";
import { paintBeatRuler, paintCommand } from "@viritura/renderer";
import { HIDDEN_ITEM_COLOR } from "../hiddenItemColor";
import { paintChordLane } from "./trackLanePainter";
import type { TimedChord, TrackSystem } from "./types";

vi.mock("@viritura/renderer", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@viritura/renderer")>()),
  paintCommand: vi.fn(),
  paintBeatRuler: vi.fn(),
}));

function mockCanvas() {
  const fillText = vi.fn();
  return {
    fillText,
    ctx: {
      beginPath: vi.fn(),
      roundRect: vi.fn(),
      rect: vi.fn(),
      clip: vi.fn(),
      fill: vi.fn(),
      save: vi.fn(),
      moveTo: vi.fn(),
      lineTo: vi.fn(),
      stroke: vi.fn(),
      fillText,
      fillRect: vi.fn(),
      strokeRect: vi.fn(),
      restore: vi.fn(),
      measureText: vi.fn(() => ({ width: 20 })),
    } as CanvasRenderingContext2D,
  };
}

describe("chord lane presentation", () => {
  it("omits labels under the header and skips crowded labels without dropping bar lines", () => {
    const { ctx, fillText } = mockCanvas();
    const system: TrackSystem = {
      id: 0,
      sourceTop: 0,
      musicHeight: 100,
      width: 110,
      measures: [5, 25, 45, 70].map((x, index) => ({
        index: index + 98,
        partIndex: 0,
        staffIndex: 0,
        x,
        y: 0,
        width: 20,
        height: 40,
        prefixWidth: 0,
        totalBeats: 4,
        beatAnchors: [],
      })),
    };
    paintChordLane(ctx, {
      system,
      chords: [],
      points: [],
      active: null,
      railY: 0,
      background: "#ffffff",
      drawHeader: false,
      clipLeft: 20,
    });
    expect(fillText.mock.calls.map(([label, x]) => [label, x])).toEqual([
      ["100", 30],
      ["102", 75],
    ]);
    expect(ctx.stroke).toHaveBeenCalledTimes(4);
    expect(ctx.roundRect).toHaveBeenCalledWith(20, 0, 70, expect.any(Number), 8);
  });

  it("uses the shared gray tint for hidden harmony, including its drag preview", () => {
    const { ctx } = mockCanvas();
    const system: TrackSystem = {
      id: 0,
      sourceTop: 0,
      musicHeight: 100,
      width: 400,
      measures: [
        {
          index: 0,
          partIndex: 0,
          staffIndex: 0,
          x: 100,
          y: 100,
          width: 300,
          height: 40,
          prefixWidth: 0,
          totalBeats: 4,
          beatAnchors: [],
        },
      ],
    };
    const hidden: TimedChord = {
      measureIndex: 0,
      symbol: { position: { fraction: [0, 1] }, root: { step: "C" }, hide: true },
    };
    const visible: TimedChord = {
      measureIndex: 0,
      symbol: { position: { fraction: [1, 4] }, root: { step: "D" } },
    };
    paintChordLane(ctx, {
      system,
      chords: [hidden, visible],
      points: [
        { measureIndex: 0, beat: 0, x: 100 },
        { measureIndex: 0, beat: 0.25, x: 118.75 },
        { measureIndex: 0, beat: 1, x: 175 },
        { measureIndex: 0, beat: 3, x: 325 },
      ],
      active: null,
      railY: 0,
      background: "#ffffff",
      ink: "#000000",
      dragPreview: { source: hidden, target: { measureIndex: 0, beat: 2, x: 250 }, valid: true, fineGrid: false },
    });
    expect(vi.mocked(paintCommand).mock.calls.map(([, command]) => "color" in command && command.color)).toEqual([
      HIDDEN_ITEM_COLOR,
      "#000000",
      HIDDEN_ITEM_COLOR,
    ]);
    expect(paintBeatRuler).toHaveBeenLastCalledWith(
      ctx,
      [expect.objectContaining({ beat: 3, x: 325 })],
      expect.objectContaining({ drawBaseline: false }),
    );
    expect(hidden.symbol.hide).toBe(true);
  });
});
