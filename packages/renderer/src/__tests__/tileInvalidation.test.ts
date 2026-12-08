import { describe, expect, it } from "vitest";
import { PatchReconstructor, type PatchFrame } from "../patchFrame";
import { changedLayerBounds, stackedDirtyBounds } from "../tileInvalidation";
import { commandBoundsTable, renderCommandBounds } from "../renderCommandBounds";
import type { DisplayList, RenderCommand } from "../wasm";

function segment(x: number, y: number, color = "#000"): DisplayList {
  return { width: 800, height: 1200, commands: [{ type: "DrawRect", x, y, w: 40, h: 40, color }] };
}

function patch(placements: PatchFrame["placements"], overlay = segment(10, 1100)): PatchFrame {
  return {
    width: 800,
    height: 1200,
    galleyOffsetY: 0,
    pages: [
      { pageNumber: 1, systemIndices: [0], yOffset: 0, height: 600 },
      { pageNumber: 2, systemIndices: [1], yOffset: 600, height: 600 },
    ],
    prefix: { commands: [], width: 800, height: 1200 },
    overlay,
    placements,
  };
}

describe("retained tile invalidation", () => {
  it("tracks old and new ink for fresh and translated systems without dirtying reused systems or global ink", () => {
    const reconstructor = new PatchReconstructor();
    const before = reconstructor.apply({
      kind: "patch",
      patch: patch([
        { kind: "fresh", segment: segment(20, 100) },
        { kind: "fresh", segment: segment(20, 700) },
      ]),
    });
    const after = reconstructor.apply({
      kind: "patch",
      patch: patch([
        { kind: "fresh", segment: segment(80, 100, "#f00") },
        { kind: "reuse", prevIndex: 1, dx: 0, dy: 0 },
      ]),
    });
    expect(changedLayerBounds(before, after)).toEqual([
      { x: 20, y: 100, x2: 60, y2: 140 },
      { x: 80, y: 100, x2: 120, y2: 140 },
    ]);
    expect(after.retainedRenderLayers!.at(-1)!.displayList.commands).toBe(
      before.retainedRenderLayers!.at(-1)!.displayList.commands,
    );
    const moved = reconstructor.apply({
      kind: "patch",
      patch: patch([
        { kind: "reuse", prevIndex: 0, dx: 0, dy: 0 },
        { kind: "reuse", prevIndex: 1, dx: 100, dy: 20 },
      ]),
    });
    expect(changedLayerBounds(after, moved)).toEqual([
      { x: 20, y: 700, x2: 60, y2: 740 },
      { x: 120, y: 720, x2: 160, y2: 760 },
    ]);
    expect(before.commands[1]).toMatchObject({ x: 20, y: 700 });
  });

  it("composes the flattened bounds table from translated and retained segment tables", () => {
    const reconstructor = new PatchReconstructor();
    const glyph = (x: number, y: number): RenderCommand => ({
      type: "DrawGlyph",
      x,
      y,
      codepoint: 0xe0a4,
      font: "Bravura",
      size: 40,
      color: "#000",
      rotation: 0,
    });
    const before = reconstructor.apply({
      kind: "patch",
      patch: patch([
        { kind: "fresh", segment: { ...segment(20, 100), commands: [glyph(20, 100)] } },
        { kind: "fresh", segment: segment(20, 700) },
      ]),
    });
    commandBoundsTable(before.commands);
    const after = reconstructor.apply({
      kind: "patch",
      patch: patch([
        { kind: "reuse", prevIndex: 0, dx: 30, dy: 15 },
        { kind: "fresh", segment: segment(60, 720) },
      ]),
    });
    const expected = after.commands.flatMap((command) => {
      const bounds = renderCommandBounds(command);
      return bounds ? [bounds.x, bounds.y, bounds.x2, bounds.y2] : [NaN, NaN, NaN, NaN];
    });
    const table = Array.from(commandBoundsTable(after.commands));
    expect(table).toHaveLength(expected.length);
    table.forEach((value, index) => expect(value).toBeCloseTo(expected[index]!, 9));
  });

  it("falls back for full publications, page membership changes, system count changes, opacity, and knockouts", () => {
    const reconstructor = new PatchReconstructor();
    const initialPatch = patch([{ kind: "fresh", segment: segment(20, 100) }]);
    const before = reconstructor.apply({ kind: "patch", patch: initialPatch });
    expect(changedLayerBounds(before, { commands: before.commands, width: 800, height: 1200 })).toBeNull();
    expect(changedLayerBounds(before, { ...before, pages: [] })).toBeNull();
    const more = reconstructor.apply({
      kind: "patch",
      patch: patch([
        { kind: "reuse", prevIndex: 0, dx: 0, dy: 0 },
        { kind: "fresh", segment: segment(20, 700) },
      ]),
    });
    expect(changedLayerBounds(before, more)).toBeNull();
    for (const command of [
      { type: "SetOpacity", opacity: 0.4 },
      { type: "EraseRect", x: 20, y: 100, w: 40, h: 40 },
    ] satisfies RenderCommand[]) {
      const next = reconstructor.apply({
        kind: "patch",
        patch: patch([{ kind: "fresh", segment: { ...segment(20, 100), commands: [command] } }]),
      });
      expect(changedLayerBounds(before, next)).toBeNull();
    }
  });

  it("includes both sheets for cross-page ink and translates only the clipped regions by the stack gap", () => {
    const frame = { ...segment(0, 0), pages: patch([]).pages };
    expect(stackedDirtyBounds([{ x: 10, y: 590, x2: 50, y2: 620 }], frame, 80)).toEqual([
      { x: 10, y: 590, x2: 50, y2: 600 },
      { x: 10, y: 680, x2: 50, y2: 700 },
    ]);
  });

  it("does not mutate retained global commands when applying galley headroom", () => {
    const reconstructor = new PatchReconstructor();
    const first = patch([], segment(10, 100));
    first.galleyOffsetY = 50;
    const before = reconstructor.apply({ kind: "patch", patch: first });
    const second = patch([], segment(10, 100));
    second.galleyOffsetY = 50;
    const after = reconstructor.apply({ kind: "patch", patch: second });
    expect(before.commands[0]).toMatchObject({ y: 150 });
    expect(after.commands[0]).toBe(before.commands[0]);
  });
});
