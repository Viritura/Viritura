import { describe, expect, it } from "vitest";
import { paintDisplayList } from "../displayListPainter";
import { SpatialIndex } from "../hitTest";
import { PatchReconstructor, type PatchFrame } from "../patchFrame";
import { commandBoundsTable } from "../renderCommandBounds";
import { translateCommandInPlace, translatedCommand, translatedSegment } from "../segmentTranslation";
import type { DisplayList, RenderCommand } from "../wasm";

/** One command of every type, with keys in binary decoder order. */
function everyCommand(ox: number): RenderCommand[] {
  return [
    { type: "DrawLine", x1: ox, y1: 1, x2: ox + 10, y2: 2, width: 1, color: "#000" },
    { type: "DrawGlyph", x: ox + 1, y: 20, codepoint: 0xe0a4, font: "Bravura", size: 32, color: "#000", rotation: 0 },
    {
      type: "DrawText",
      x: ox + 2,
      y: 30,
      size: 10,
      color: "#000",
      align: "left",
      baseline: "alphabetic",
      font: "serif",
      text: "dolce",
    },
    {
      type: "DrawRotatedText",
      x: ox + 3,
      y: 31,
      size: 10,
      color: "#000",
      align: "left",
      baseline: "alphabetic",
      font: "serif",
      text: "rit.",
      rotation: 0.5,
    },
    {
      type: "DrawStretchedGlyph",
      x: ox + 4,
      y: 40,
      codepoint: 0xe0a3,
      font: "Bravura",
      size: 32,
      color: "#000",
      scale_x: 1.5,
    },
    { type: "DrawRect", x: ox + 5, y: 50, w: 6, h: 7, color: "#123" },
    { type: "SetOpacity", opacity: 0.5 },
    { type: "DrawCircle", cx: ox + 6, cy: 60, r: 3, color: "#000" },
    { type: "DrawEllipse", cx: ox + 7, cy: 70, rx: 4, ry: 2, angle: 0.1, filled: true, color: "#000" },
    {
      type: "DrawBezier",
      x1: ox,
      y1: 80,
      cx1: ox + 2,
      cy1: 78,
      cx2: ox + 6,
      cy2: 78,
      x2: ox + 8,
      y2: 80,
      width: 1,
      color: "#000",
    },
    { type: "DrawQuadratic", x1: ox, y1: 90, cx: ox + 4, cy: 86, x2: ox + 8, y2: 90, width: 1, color: "#000" },
    {
      type: "DrawFilledBezier",
      x1: ox,
      y1: 100,
      x2: ox + 20,
      y2: 100,
      ocx1: ox + 5,
      ocy1: 94,
      ocx2: ox + 15,
      ocy2: 94,
      icx1: ox + 15,
      icy1: 96,
      icx2: ox + 5,
      icy2: 96,
      ix1: ox + 20,
      iy1: 100,
      ix2: ox,
      iy2: 100,
      color: "#000",
      line_style: 0,
    },
    {
      type: "DrawPolygon",
      points: [
        [ox, 110],
        [ox + 5, 115],
        [ox, 120],
      ],
      color: "#000",
    },
    { type: "SetOpacity", opacity: 1 },
    { type: "EraseRect", x: ox + 9, y: 125, w: 3, h: 3 },
  ] as RenderCommand[];
}

function segment(ox: number): DisplayList {
  const commands = everyCommand(ox);
  return {
    width: 0,
    height: 0,
    commands,
    elementIds: commands.map((_, index) => `p0/m${ox}/s0/e${index}`),
    elementBboxes: commands.map((_, index) => ({
      elementId: `p0/m${ox}/s0/e${index}`,
      bbox: { x: ox + index, y: index * 10, width: 8, height: 9 },
    })),
    slurGeometries: [
      {
        elementId: `slur${ox}`,
        p0x: ox,
        p0y: 1,
        p1x: ox + 1,
        p1y: 2,
        p2x: ox + 3,
        p2y: 2,
        p3x: ox + 4,
        p3y: 1,
        thickness: 1,
        curveDir: 1,
        sp: 8,
      },
    ],
    measureBounds: [
      {
        index: 0,
        partIndex: 0,
        partId: "P1",
        staffIndex: 0,
        x: ox,
        width: 100,
        y: 0,
        height: 32,
        prefixWidth: 10,
        totalBeats: 4,
        beatAnchors: [
          [0, ox + 12],
          [1, ox + 40],
        ],
        clefChanges: [{ x: ox + 50, sign: "F" }],
      },
    ],
  };
}

/** The former reuse path: structurally clone, then translate in place. */
function clonedAndTranslated(source: DisplayList, dx: number, dy: number): DisplayList {
  const clone = structuredClone(source);
  for (const command of clone.commands) translateCommandInPlace(command, dx, dy);
  for (const entry of clone.elementBboxes ?? []) {
    entry.bbox.x += dx;
    entry.bbox.y += dy;
  }
  for (const slur of clone.slurGeometries ?? []) {
    slur.p0x += dx;
    slur.p0y += dy;
    slur.p1x += dx;
    slur.p1y += dy;
    slur.p2x += dx;
    slur.p2y += dy;
    slur.p3x += dx;
    slur.p3y += dy;
  }
  for (const bound of clone.measureBounds ?? []) {
    bound.x += dx;
    bound.y += dy;
    for (const anchor of bound.beatAnchors) anchor[1] += dx;
    for (const change of bound.clefChanges ?? []) change.x += dx;
  }
  return clone;
}

function patch(placements: PatchFrame["placements"]): { kind: "patch"; patch: PatchFrame } {
  const empty = (): DisplayList => ({ width: 0, height: 0, commands: [] });
  return {
    kind: "patch",
    patch: { width: 400, height: 200, galleyOffsetY: 0, pages: [], prefix: empty(), overlay: empty(), placements },
  };
}

/** Canvas calls and state writes, so painted output can be compared. */
function recordingContext(): { ctx: CanvasRenderingContext2D; calls: unknown[] } {
  const calls: unknown[] = [];
  const target: Record<string | symbol, unknown> = {};
  const ctx = new Proxy(target, {
    get(_, key) {
      if (key in target) return target[key];
      return (...args: unknown[]) => {
        calls.push([key, ...args]);
        return { width: 10 };
      };
    },
    set(_, key, value) {
      calls.push([key, "=", value]);
      target[key] = value;
      return true;
    },
  });
  return { ctx: ctx as unknown as CanvasRenderingContext2D, calls };
}

describe("translated segment copies", () => {
  it("match a clone-and-translate for every command type without touching the source", () => {
    const source = segment(100);
    const before = structuredClone(source);
    const copy = translatedSegment(source, 30, -7);
    const reference = clonedAndTranslated(source, 30, -7);

    expect(copy).toEqual(reference);
    expect(source).toEqual(before);
    source.commands.forEach((command, index) => {
      expect(Object.keys(translatedCommand(command, 1, 1))).toEqual(Object.keys(command));
      expect(copy.commands[index]).not.toBe(command);
    });
    expect(commandBoundsTable(copy.commands)).toEqual(commandBoundsTable(reference.commands));
  });

  it("assemble shifted reuses that paint and hit-test like the cloned path", () => {
    const reconstructor = new PatchReconstructor();
    const first = segment(0);
    const second = segment(150);
    reconstructor.apply(
      patch([
        { kind: "fresh", segment: first },
        { kind: "fresh", segment: second },
      ]),
    );
    const firstBefore = structuredClone(first);
    const assembled = reconstructor.apply(
      patch([
        { kind: "reuse", prevIndex: 0, dx: 0, dy: 0 },
        { kind: "reuse", prevIndex: 1, dx: 40, dy: 12 },
      ]),
    );
    assembled.finalizeRetainedFrame?.();

    const shifted = clonedAndTranslated(segment(150), 40, 12);
    const reference: DisplayList = {
      width: 400,
      height: 200,
      commands: [...firstBefore.commands, ...shifted.commands],
      elementIds: [...firstBefore.elementIds!, ...shifted.elementIds!],
      elementBboxes: [...firstBefore.elementBboxes!, ...shifted.elementBboxes!],
      slurGeometries: [...firstBefore.slurGeometries!, ...shifted.slurGeometries!],
      measureBounds: [...firstBefore.measureBounds!, ...shifted.measureBounds!],
    };

    expect(assembled.commands).toEqual(reference.commands);
    expect(assembled.elementBboxes).toEqual(reference.elementBboxes);
    expect(assembled.slurGeometries).toEqual(reference.slurGeometries);
    expect(assembled.measureBounds).toEqual(reference.measureBounds);
    expect(commandBoundsTable(assembled.commands)).toEqual(commandBoundsTable(reference.commands));
    expect(assembled.retainedRenderLayers?.[1]?.bounds).toEqual(
      new PatchReconstructor().apply(
        patch([
          { kind: "fresh", segment: segment(0) },
          { kind: "fresh", segment: shifted },
        ]),
      ).retainedRenderLayers?.[1]?.bounds,
    );
    // The previously published segment stays on screen until the swap.
    expect(second).toEqual(segment(150));

    const painted = recordingContext();
    const expected = recordingContext();
    paintDisplayList(painted.ctx, assembled);
    paintDisplayList(expected.ctx, reference);
    expect(painted.calls.length).toBeGreaterThan(30);
    expect(painted.calls).toEqual(expected.calls);

    const hits = SpatialIndex.fromDisplayList(assembled);
    const referenceHits = SpatialIndex.fromDisplayList(reference);
    let hitCount = 0;
    for (let x = 0; x < 260; x += 7) {
      for (let y = -10; y < 150; y += 7) {
        const hit = hits.hitTest(x, y);
        if (hit) hitCount++;
        expect(hit).toBe(referenceHits.hitTest(x, y));
      }
    }
    expect(hitCount).toBeGreaterThan(10);
  });

  it("reuses cached translated copies when a retained segment revisits two offsets", () => {
    const reconstructor = new PatchReconstructor();
    const first = segment(0);
    const second = segment(150);
    reconstructor.apply(
      patch([
        { kind: "fresh", segment: first },
        { kind: "fresh", segment: second },
      ]),
    );
    const firstShift = reconstructor.apply(
      patch([
        { kind: "reuse", prevIndex: 0, dx: 0, dy: 0 },
        { kind: "reuse", prevIndex: 1, dx: 40, dy: 12 },
      ]),
    );
    const firstCopy = firstShift.retainedRenderLayers![2]!.displayList;
    const firstCopyBefore = structuredClone(firstCopy);
    const secondShift = reconstructor.apply(
      patch([
        { kind: "reuse", prevIndex: 0, dx: 0, dy: 0 },
        { kind: "reuse", prevIndex: 1, dx: 80, dy: 24 },
      ]),
    );
    const secondCopy = secondShift.retainedRenderLayers![2]!.displayList;
    expect(secondCopy).not.toBe(firstCopy);

    const returnedFirst = reconstructor.apply(
      patch([
        { kind: "reuse", prevIndex: 0, dx: 0, dy: 0 },
        { kind: "reuse", prevIndex: 1, dx: 40, dy: 12 },
      ]),
    );
    expect(returnedFirst.retainedRenderLayers![2]!.displayList).toBe(firstCopy);
    expect(returnedFirst.retainedRenderLayers![2]!.bounds).toEqual(firstShift.retainedRenderLayers![2]!.bounds);

    const returnedSecond = reconstructor.apply(
      patch([
        { kind: "reuse", prevIndex: 0, dx: 0, dy: 0 },
        { kind: "reuse", prevIndex: 1, dx: 80, dy: 24 },
      ]),
    );
    expect(returnedSecond.retainedRenderLayers![2]!.displayList).toBe(secondCopy);
    expect(firstCopy).toEqual(firstCopyBefore);
    expect(second).toEqual(segment(150));
  });
});
