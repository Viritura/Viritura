import { describe, expect, it, vi } from "vitest";
import type { DisplayList, MeasureBounds } from "@viritura/renderer";
import {
  findCursorMeasureBounds,
  paintCollaboratorCursors,
  type RemoteCollaboratorCursor,
} from "./collaboratorCursorOverlay";

const BOUNDS: MeasureBounds[] = [
  {
    index: 0,
    partIndex: 0,
    partId: "P1",
    staffIndex: 0,
    x: 40,
    width: 120,
    y: 100,
    height: 40,
    prefixWidth: 28,
  },
  {
    index: 0,
    partIndex: 1,
    partId: "P2",
    staffIndex: 1,
    x: 40,
    width: 120,
    y: 180,
    height: 40,
    prefixWidth: 28,
  },
  {
    index: 1,
    partIndex: 0,
    partId: "P1",
    staffIndex: 0,
    x: 160,
    width: 110,
    y: 100,
    height: 40,
    prefixWidth: 0,
    sourcePartIndices: [0, 2],
  },
];

describe("findCursorMeasureBounds", () => {
  it("matches exact measure, part, and staff index", () => {
    const match = findCursorMeasureBounds(BOUNDS, { measureIndex: 0, partIndex: 1, staffIndex: 1 });
    expect(match?.y).toBe(180);
  });

  it("matches condensed staves via sourcePartIndices", () => {
    const match = findCursorMeasureBounds(BOUNDS, { measureIndex: 1, partIndex: 2 });
    expect(match?.x).toBe(160);
  });

  it("falls back to the first matching measure when the peer's part is hidden", () => {
    const match = findCursorMeasureBounds(BOUNDS, { measureIndex: 0, partIndex: 9 });
    expect(match?.y).toBe(100);
  });
});

describe("paintCollaboratorCursors", () => {
  it("paints highlight, caret, Bravura glyph, and label in engine space", () => {
    const fillRect = vi.fn();
    const fillText = vi.fn();
    const fill = vi.fn();
    const ctx = {
      save: vi.fn(),
      restore: vi.fn(),
      beginPath: vi.fn(),
      moveTo: vi.fn(),
      lineTo: vi.fn(),
      quadraticCurveTo: vi.fn(),
      closePath: vi.fn(),
      measureText: vi.fn(() => ({ width: 42 })),
      fillRect,
      fillText,
      fill,
      fillStyle: "",
      globalAlpha: 1,
      font: "",
      textBaseline: "alphabetic",
    } as unknown as CanvasRenderingContext2D;

    const dl = { commands: [], width: 400, height: 300, measureBounds: BOUNDS } as unknown as DisplayList;
    const cursors: RemoteCollaboratorCursor[] = [
      {
        clientId: 2,
        color: "#16a34a",
        glyph: "\uE4C0",
        label: "Fermata",
        measureIndex: 0,
        partIndex: 0,
      },
    ];

    paintCollaboratorCursors(ctx, dl, cursors);

    expect(fillRect).toHaveBeenCalledTimes(2);
    expect(fill).toHaveBeenCalledTimes(1);
    expect(fillText).toHaveBeenCalledWith("\uE4C0", expect.any(Number), expect.any(Number));
    expect(fillText).toHaveBeenCalledWith("Fermata", expect.any(Number), expect.any(Number));
  });
});
