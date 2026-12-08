import { describe, it, expect } from "vitest";
import { splitCommandsByPage } from "../pageCommandSplit";
import type { DisplayList, RenderCommand, PageLayout } from "../wasm";
import { PatchReconstructor, type PatchFrame } from "../patchFrame";

function makeDisplayList(commands: RenderCommand[], pages?: PageLayout[]): DisplayList {
  const totalHeight = pages ? pages.reduce((h, p) => Math.max(h, p.yOffset + p.height), 0) : 600;
  const dl: DisplayList = {
    commands,
    width: 800,
    height: totalHeight,
  };
  if (pages) {
    dl.pages = pages;
  }
  return dl;
}

describe("splitCommandsByPage", () => {
  it("repartitions only changed segments and keeps untouched page arrays when an edit changes command count", () => {
    const reconstructor = new PatchReconstructor();
    const segment = (y: number): DisplayList =>
      makeDisplayList([{ type: "DrawRect", x: 10, y, w: 20, h: 20, color: "#000" }]);
    const frame: PatchFrame = {
      width: 800,
      height: 600,
      galleyOffsetY: 0,
      pages: [
        { pageNumber: 1, systemIndices: [0], yOffset: 0, height: 300 },
        { pageNumber: 2, systemIndices: [1], yOffset: 300, height: 300 },
      ],
      prefix: makeDisplayList([]),
      overlay: makeDisplayList([]),
      placements: [
        { kind: "fresh", segment: segment(100) },
        { kind: "fresh", segment: segment(400) },
      ],
    };
    const before = reconstructor.apply({ kind: "patch", patch: frame });
    const split = splitCommandsByPage(before);
    const fresh = segment(120);
    fresh.commands.push({ type: "DrawRect", x: 15, y: 120, w: 5, h: 5, color: "#f00" });
    const after = reconstructor.apply({
      kind: "patch",
      patch: {
        ...frame,
        placements: [
          { kind: "fresh", segment: fresh },
          { kind: "reuse", prevIndex: 1, dx: 0, dy: 0 },
        ],
      },
    });
    const updated = splitCommandsByPage(after);
    expect(updated[0]!.commands).toHaveLength(2);
    expect(updated[1]!.commands).toBe(split[1]!.commands);
    expect(updated.map((entry) => entry.commands)).toEqual(
      splitCommandsByPage({
        commands: after.commands,
        width: after.width,
        height: after.height,
        pages: after.pages,
      }).map((entry) => entry.commands),
    );
    const reflowed = splitCommandsByPage({
      ...after,
      pages: [{ pageNumber: 1, systemIndices: [0, 1], yOffset: 0, height: 600 }],
    });
    expect(reflowed[0]!.commands).toHaveLength(3);
  });
  it("splits each published frame once, even when another frame is split in between", () => {
    const pages: PageLayout[] = [
      { pageNumber: 1, systemIndices: [0], yOffset: 0, height: 300 },
      { pageNumber: 2, systemIndices: [1], yOffset: 300, height: 300 },
    ];
    let yReads = 0;
    const counted = { type: "DrawRect", x: 10, w: 20, h: 20, color: "#000" } as RenderCommand & { y: number };
    Object.defineProperty(counted, "y", {
      get: () => {
        yReads++;
        return 100;
      },
    });
    const frame = makeDisplayList([counted, { type: "DrawRect", x: 10, y: 400, w: 20, h: 20, color: "#000" }], pages);
    const first = splitCommandsByPage(frame);
    const readsAfterFirst = yReads;
    splitCommandsByPage(
      makeDisplayList(
        [{ type: "DrawRect", x: 10, y: 50, w: 20, h: 20, color: "#000" }],
        [{ pageNumber: 1, systemIndices: [0], yOffset: 0, height: 600 }],
      ),
    );
    const second = splitCommandsByPage(frame);
    expect(second).toBe(first);
    expect(yReads).toBe(readsAfterFirst);
    expect(second.map((page) => page.commands.length)).toEqual([1, 1]);
  });
  it("should treat entire list as one page when no pages metadata", () => {
    const dl = makeDisplayList([{ type: "DrawRect", x: 0, y: 0, w: 100, h: 50, color: "#000" }]);
    const result = splitCommandsByPage(dl);
    expect(result).toHaveLength(1);
    expect(result[0]!.commands).toHaveLength(1);
  });

  it("should split commands into correct pages based on y coordinate", () => {
    const pages: PageLayout[] = [
      { pageNumber: 1, systemIndices: [0], yOffset: 0, height: 300 },
      { pageNumber: 2, systemIndices: [1], yOffset: 300, height: 300 },
    ];

    const commands: RenderCommand[] = [
      { type: "DrawRect", x: 0, y: 100, w: 100, h: 50, color: "#000" },
      { type: "DrawRect", x: 0, y: 400, w: 100, h: 50, color: "#000" },
    ];

    const dl = makeDisplayList(commands, pages);
    const result = splitCommandsByPage(dl);
    expect(result).toHaveLength(2);
    expect(result[0]!.commands).toHaveLength(1);
    expect(result[1]!.commands).toHaveLength(1);
  });

  it("should handle DrawGlyph y-coordinate for page assignment", () => {
    const pages: PageLayout[] = [
      { pageNumber: 1, systemIndices: [0], yOffset: 0, height: 500 },
      { pageNumber: 2, systemIndices: [1], yOffset: 500, height: 500 },
    ];

    const commands: RenderCommand[] = [
      {
        type: "DrawGlyph",
        x: 10,
        y: 250,
        codepoint: 0xe050,
        font: "Bravura",
        size: 40,
        color: "#000",
        rotation: 0,
      },
      {
        type: "DrawGlyph",
        x: 10,
        y: 750,
        codepoint: 0xe0a4,
        font: "Bravura",
        size: 40,
        color: "#000",
        rotation: 0,
      },
    ];

    const dl = makeDisplayList(commands, pages);
    const result = splitCommandsByPage(dl);
    expect(result[0]!.commands).toHaveLength(1);
    expect(result[1]!.commands).toHaveLength(1);
  });

  it("should assign line commands based on minimum y", () => {
    const pages: PageLayout[] = [
      { pageNumber: 1, systemIndices: [0], yOffset: 0, height: 300 },
      { pageNumber: 2, systemIndices: [1], yOffset: 300, height: 300 },
    ];

    const commands: RenderCommand[] = [
      {
        type: "DrawLine",
        x1: 0,
        y1: 100,
        x2: 100,
        y2: 200,
        width: 1,
        color: "#000",
      },
    ];

    const dl = makeDisplayList(commands, pages);
    const result = splitCommandsByPage(dl);
    expect(result[0]!.commands).toHaveLength(1);
    expect(result[1]!.commands).toHaveLength(0);
  });
  it("assigns an erase mask to every page it crosses", () => {
    const pages: PageLayout[] = [
      { pageNumber: 1, systemIndices: [0], yOffset: 0, height: 300 },
      { pageNumber: 2, systemIndices: [1], yOffset: 300, height: 300 },
    ];
    const mask: RenderCommand = { type: "EraseRect", x: 10, y: 290, w: 50, h: 40 };
    const dl = makeDisplayList([mask], pages);
    expect(splitCommandsByPage(dl).map((entry) => entry.commands.includes(mask))).toEqual([true, true]);
  });
});
