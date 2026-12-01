// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { SpatialIndex, type DisplayList } from "@viritura/renderer";
import { repaintCanvas } from "../repaintCanvas";
import { computePagePlacements, placementCommandOffset } from "../viewportGeometry";

const { selectionPaint, previewPaint } = vi.hoisted(() => ({
  selectionPaint: vi.fn(),
  previewPaint: vi.fn(),
}));
vi.mock("@viritura/renderer", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@viritura/renderer")>()),
  paintCommandsCulled: vi.fn(),
  paintSelectionOverlay: selectionPaint,
  paintSpannerDragPreview: previewPaint,
}));
vi.mock("../paperPattern", () => ({
  getPaperPattern: () => ({ pattern: null, cream: "#fff", ready: null }),
}));

function canvasWithTransforms() {
  let transform = { e: 0, f: 0 };
  const stack: (typeof transform)[] = [];
  const ctx = {
    setTransform: (_a: number, _b: number, _c: number, _d: number, e: number, f: number) => {
      transform = { e, f };
    },
    getTransform: () => ({ ...transform }),
    save: () => stack.push({ ...transform }),
    restore: () => {
      transform = stack.pop()!;
    },
    translate: (x: number, y: number) => {
      transform.e += x;
      transform.f += y;
    },
    beginPath: vi.fn(),
    rect: vi.fn(),
    clip: vi.fn(),
    clearRect: vi.fn(),
    fillRect: vi.fn(),
  };
  const canvas = document.createElement("canvas");
  canvas.width = 5000;
  canvas.height = 5000;
  Object.defineProperty(canvas, "getContext", { value: () => ctx });
  return canvas;
}

const displayList: DisplayList = {
  commands: [],
  width: 800,
  height: 3000,
  pages: [0, 1, 2].map((i) => ({
    pageNumber: i + 1,
    yOffset: i * 1000,
    height: 1000,
    systemIndices: [],
  })),
};

beforeEach(() => vi.clearAllMocks());

describe("spread interaction overlays", () => {
  it.each(["spread", "spread-h"] as const)("propagates the explicit voice in %s", (viewMode) => {
    repaintCanvas({
      canvas: canvasWithTransforms(),
      displayList,
      viewMode,
      scrollX: 0,
      scrollY: 0,
      zoom: 1,
      bare: true,
      spatialIndex: new SpatialIndex([]),
      selectedIds: new Set(["p0/m0/s0/event"]),
      selectionVoiceIndex: 2,
    });
    expect(selectionPaint).toHaveBeenCalledTimes(3);
    for (const call of selectionPaint.mock.calls) expect(call[5]).toBe(2);
  });

  it.each(["spread", "spread-h"] as const)("paints previews within the page transform in %s", (viewMode) => {
    const transforms: { e: number; f: number }[] = [];
    previewPaint.mockImplementation((ctx: CanvasRenderingContext2D) => {
      transforms.push(ctx.getTransform());
    });
    const dragPreview = { bbox: { x: 100, y: 2040, width: 120, height: 48 }, handle: "end" as const, dragX: 250 };
    repaintCanvas({
      canvas: canvasWithTransforms(),
      displayList,
      viewMode,
      scrollX: 0,
      scrollY: 0,
      zoom: 1,
      bare: true,
      dragPreview,
    });
    const offsets = computePagePlacements(displayList, viewMode).map(placementCommandOffset);
    expect(transforms).toEqual(offsets.map(({ dx, dy }) => ({ e: dx, f: dy })));
    expect(previewPaint).toHaveBeenCalledTimes(3);
    for (const call of previewPaint.mock.calls) expect(call.slice(1, 4)).toEqual([dragPreview.bbox, "end", 250]);
  });
});
