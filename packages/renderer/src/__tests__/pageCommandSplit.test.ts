import { describe, it, expect } from "vitest";
import { splitCommandsByPage } from "../pageCommandSplit";
import type { DisplayList, RenderCommand, PageLayout } from "../wasm";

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
