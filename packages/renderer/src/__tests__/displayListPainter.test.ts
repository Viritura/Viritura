import { describe, it, expect, vi, beforeEach } from "vitest";
import type { DisplayList, RenderCommand, DrawGlyph } from "../wasm";
import { loadMusicFont, paintDisplayList } from "../displayListPainter";
import type { GlyphAtlas } from "../glyphAtlas";
import { paintCommandsCulled } from "../tileCache";

describe("loadMusicFont", () => {
  it("loads the music font into a separate document without disturbing the cached main font", async () => {
    const mainFonts = { add: vi.fn() };
    const targetFonts = { add: vi.fn() };
    vi.stubGlobal("document", { fonts: mainFonts, querySelector: () => null });
    vi.stubGlobal(
      "FontFace",
      class {
        constructor(readonly family: string) {}
        async load() {
          return this;
        }
      },
    );
    try {
      expect((await loadMusicFont({ textFont: false })).failed).toEqual([]);
      expect((await loadMusicFont({ textFont: false })).failed).toEqual([]);
      expect(mainFonts.add).toHaveBeenCalledTimes(1);
      expect(
        (await loadMusicFont({ textFont: false, targetFonts: targetFonts as unknown as FontFaceSet })).failed,
      ).toEqual([]);
      expect(targetFonts.add).toHaveBeenCalledOnce();
      expect(targetFonts.add).toHaveBeenCalledWith(expect.objectContaining({ family: "Bravura" }));
      expect(mainFonts.add).toHaveBeenCalledTimes(1);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("reports a failed music font when loading into another document", async () => {
    const targetFonts = { add: vi.fn() };
    const failure = new Error("Font unavailable");
    const warning = vi.spyOn(console, "warn").mockImplementation(() => {});
    vi.stubGlobal("document", { fonts: { add: vi.fn() }, querySelector: () => null });
    vi.stubGlobal(
      "FontFace",
      class {
        async load() {
          throw failure;
        }
      },
    );
    try {
      expect(
        (await loadMusicFont({ textFont: false, targetFonts: targetFonts as unknown as FontFaceSet })).failed,
      ).toEqual(["Bravura"]);
      expect(targetFonts.add).not.toHaveBeenCalled();
      expect(warning).toHaveBeenCalledWith("Failed to load Bravura font:", failure);
    } finally {
      warning.mockRestore();
      vi.unstubAllGlobals();
    }
  });
});

/**
 * Create a minimal mock CanvasRenderingContext2D with the methods
 * used by paintDisplayList.
 */
function createMockCtx(): CanvasRenderingContext2D {
  return {
    clearRect: vi.fn(),
    fillRect: vi.fn(),
    fillText: vi.fn(),
    beginPath: vi.fn(),
    moveTo: vi.fn(),
    lineTo: vi.fn(),
    stroke: vi.fn(),
    fill: vi.fn(),
    arc: vi.fn(),
    ellipse: vi.fn(),
    bezierCurveTo: vi.fn(),
    quadraticCurveTo: vi.fn(),
    save: vi.fn(),
    restore: vi.fn(),
    translate: vi.fn(),
    rotate: vi.fn(),
    fillStyle: "",
    strokeStyle: "",
    lineWidth: 0,
    lineCap: "butt",
    font: "",
    textAlign: "left",
    textBaseline: "alphabetic",
  } as unknown as CanvasRenderingContext2D;
}

describe("paintDisplayList", () => {
  let ctx: CanvasRenderingContext2D;

  beforeEach(() => {
    ctx = createMockCtx();
  });

  it("rotates glissando lettering about its anchor and restores the transform", () => {
    paintDisplayList(ctx, {
      width: 200,
      height: 100,
      commands: [
        {
          type: "DrawRotatedText",
          x: 80,
          y: 40,
          text: "gliss.",
          font: "serif italic",
          size: 20,
          color: "#000000",
          align: "center",
          baseline: "alphabetic",
          rotation: -0.3,
        },
        {
          type: "DrawText",
          x: 100,
          y: 80,
          text: "normal",
          font: "serif",
          size: 20,
          color: "#000000",
          align: "left",
          baseline: "alphabetic",
        },
      ],
    });
    expect(ctx.translate).toHaveBeenCalledWith(80, 40);
    expect(ctx.rotate).toHaveBeenCalledExactlyOnceWith(-0.3);
    expect(ctx.fillText).toHaveBeenNthCalledWith(1, "gliss.", 0, 0);
    expect(ctx.restore).toHaveBeenCalled();
    expect(ctx.fillText).toHaveBeenNthCalledWith(2, "normal", 100, 80);
  });

  it("uses the Arial stack for sans-serif while retaining bundled serif text", () => {
    const fonts: string[] = [];
    ctx.fillText = () => {
      fonts.push(ctx.font);
    };
    const commands: RenderCommand[] = ["sans-serif bold", "serif bold"].map((font) => ({
      type: "DrawText",
      x: 50,
      y: 50,
      text: "J",
      font,
      size: 28,
      color: "#000000",
      align: "center",
      baseline: "alphabetic",
    }));
    paintDisplayList(ctx, { commands, width: 100, height: 100 });
    expect(fonts).toEqual(["bold 28px Arial, sans-serif", 'bold 28px "Viritura Serif", serif']);
  });

  it("should clear the canvas and fill white background", () => {
    const displayList: DisplayList = {
      commands: [],
      width: 800,
      height: 600,
    };

    paintDisplayList(ctx, displayList);

    expect(ctx.clearRect).toHaveBeenCalledWith(0, 0, 800, 600);
    expect(ctx.fillRect).toHaveBeenCalledWith(0, 0, 800, 600);
  });

  it("should leave the cleared canvas transparent when background is null", () => {
    const displayList: DisplayList = {
      commands: [],
      width: 800,
      height: 600,
    };

    paintDisplayList(ctx, displayList, undefined, null);

    expect(ctx.clearRect).toHaveBeenCalledWith(0, 0, 800, 600);
    expect(ctx.fillRect).not.toHaveBeenCalled();
  });

  it("should handle DrawGlyph command with correct font and codepoint", () => {
    // SMuFL codepoint for treble clef: U+E050
    const glyphCmd: DrawGlyph = {
      type: "DrawGlyph",
      x: 50,
      y: 100,
      codepoint: 0xe050,
      font: "Bravura",
      size: 40,
      color: "#000000",
      rotation: 0,
    };

    const displayList: DisplayList = {
      commands: [glyphCmd],
      width: 800,
      height: 600,
    };

    paintDisplayList(ctx, displayList);

    expect(ctx.fillStyle).toBe("#000000");
    expect(ctx.font).toBe("40px Bravura");
    expect(ctx.textAlign).toBe("left");
    expect(ctx.textBaseline).toBe("alphabetic");
    expect(ctx.fillText).toHaveBeenCalledWith(String.fromCodePoint(0xe050), 50, 100);
  });

  it("should handle DrawLine command", () => {
    const lineCmd: RenderCommand = {
      type: "DrawLine",
      x1: 10,
      y1: 20,
      x2: 300,
      y2: 20,
      width: 1.5,
      color: "#000000",
    };

    const displayList: DisplayList = {
      commands: [lineCmd],
      width: 800,
      height: 600,
    };

    paintDisplayList(ctx, displayList);

    expect(ctx.beginPath).toHaveBeenCalled();
    expect(ctx.moveTo).toHaveBeenCalledWith(10, 20);
    expect(ctx.lineTo).toHaveBeenCalledWith(300, 20);
    expect(ctx.stroke).toHaveBeenCalled();
  });

  it("should handle DrawRect command", () => {
    const rectCmd: RenderCommand = {
      type: "DrawRect",
      x: 0,
      y: 0,
      w: 100,
      h: 50,
      color: "#FF0000",
    };

    const displayList: DisplayList = {
      commands: [rectCmd],
      width: 800,
      height: 600,
    };

    paintDisplayList(ctx, displayList);

    // fillRect is called for background + the rect command
    expect(ctx.fillRect).toHaveBeenCalledWith(0, 0, 100, 50);
  });

  it("should process multiple commands in order", () => {
    const commands: RenderCommand[] = [
      {
        type: "DrawLine",
        x1: 0,
        y1: 0,
        x2: 100,
        y2: 0,
        width: 1,
        color: "#000000",
      },
      {
        type: "DrawGlyph",
        x: 10,
        y: 20,
        codepoint: 0xe050,
        font: "Bravura",
        size: 32,
        color: "#000000",
        rotation: 0,
      },
      {
        type: "DrawRect",
        x: 50,
        y: 50,
        w: 10,
        h: 100,
        color: "#000000",
      },
    ];

    const displayList: DisplayList = {
      commands,
      width: 800,
      height: 600,
    };

    paintDisplayList(ctx, displayList);

    // Background clear + fill, then 3 commands processed
    expect(ctx.clearRect).toHaveBeenCalledTimes(1);
    // fillRect: 1 background + 1 DrawRect = 2
    expect(ctx.fillRect).toHaveBeenCalledTimes(2);
    expect(ctx.stroke).toHaveBeenCalledTimes(1);
    expect(ctx.fillText).toHaveBeenCalledTimes(1);
  });
});

describe("glyph atlas dispatch", () => {
  const glyph = (rotation?: number): RenderCommand =>
    ({
      type: "DrawGlyph",
      x: 10,
      y: 20,
      codepoint: 0xeaa9,
      font: "Bravura",
      size: 32,
      color: "#000000",
      ...(rotation === undefined ? {} : { rotation }),
    }) as RenderCommand;
  const builtAtlas = (): GlyphAtlas => ({ isBuilt: true, drawGlyph: vi.fn(() => true) }) as unknown as GlyphAtlas;
  const painters: [string, (ctx: CanvasRenderingContext2D, cmds: RenderCommand[], atlas: GlyphAtlas) => void][] = [
    ["paintCommandsCulled", (ctx, cmds, atlas) => paintCommandsCulled(ctx, cmds, atlas, -1e6, 1e6, -1e6, 1e6)],
    [
      "paintDisplayList",
      (ctx, cmds, atlas) => paintDisplayList(ctx, { width: 100, height: 100, commands: cmds }, atlas),
    ],
  ];

  it.each(painters)("%s blits unrotated glyphs, including omitted rotation, from the atlas", (_, paint) => {
    const ctx = createMockCtx();
    const atlas = builtAtlas();
    paint(ctx, [glyph(), glyph(0)], atlas);
    expect(atlas.drawGlyph).toHaveBeenCalledTimes(2);
    expect(ctx.fillText).not.toHaveBeenCalled();
  });

  it.each(painters)("%s paints rotated glyphs with the font instead of the unrotated atlas", (_, paint) => {
    const ctx = createMockCtx();
    const atlas = builtAtlas();
    paint(ctx, [glyph(0.5)], atlas);
    expect(atlas.drawGlyph).not.toHaveBeenCalled();
    expect(ctx.rotate).toHaveBeenCalledExactlyOnceWith(0.5);
    expect(ctx.fillText).toHaveBeenCalledExactlyOnceWith(String.fromCodePoint(0xeaa9), 0, 0);
  });
});
