import { describe, expect, it, vi } from "vitest";
import { paintCommand } from "@viritura/renderer";
import { HIDDEN_ITEM_COLOR } from "../../score/hiddenItems";
import { paintChordLane } from "./trackLanePainter";
import type { TimedChord, TrackSystem } from "./types";

vi.mock("@viritura/renderer", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@viritura/renderer")>()),
  paintCommand: vi.fn(),
  paintBeatRuler: vi.fn(),
}));

describe("hidden chord lane presentation", () => {
  it("uses the shared gray tint for hidden harmony, including its drag preview", () => {
    const ctx = {
      beginPath: vi.fn(),
      roundRect: vi.fn(),
      fill: vi.fn(),
      save: vi.fn(),
      moveTo: vi.fn(),
      lineTo: vi.fn(),
      stroke: vi.fn(),
      fillText: vi.fn(),
      fillRect: vi.fn(),
      strokeRect: vi.fn(),
      restore: vi.fn(),
      measureText: vi.fn(() => ({ width: 20 })),
    } as CanvasRenderingContext2D;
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
      points: [],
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
    expect(hidden.symbol.hide).toBe(true);
  });
});
