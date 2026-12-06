import { describe, it, expect, vi, beforeEach, afterAll } from "vitest";
import { TileCache } from "../tileCache";
import type { DisplayList, RenderCommand } from "../wasm";
import { PatchReconstructor, type PatchFrame } from "../patchFrame";
import { splitCommandsByPage } from "../pageCommandSplit";

/**
 * Records the canvas operations relevant to these tests across every tile
 * context the cache creates. DrawRect → fillRect; SetOpacity → globalAlpha.
 */
interface Recorder {
  rects: Array<{ x: number; y: number; w: number; h: number }>;
  alphas: number[];
  clears: number;
  clips: number;
  paths: Array<{ x: number; y: number; w: number; h: number }>;
}

function makeRecordingCtx(rec: Recorder): CanvasRenderingContext2D {
  let alpha = 1;
  const fillRect = (x: number, y: number, w: number, h: number) => {
    // The opaque tile-background clear is a full-tile fillRect at 0,0; ignore it.
    if (x === 0 && y === 0 && w >= 256 && h >= 256) return;
    rec.rects.push({ x, y, w, h });
  };
  const base: Record<string, unknown> = {
    fillRect,
    canvas: { width: 256, height: 256 },
    getTransform: () => ({ a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 }),
    clip: () => {
      rec.clips++;
    },
    rect: (x: number, y: number, w: number, h: number) => {
      rec.paths.push({ x, y, w, h });
    },
    clearRect: () => {
      rec.clears++;
    },
    fillStyle: "",
    strokeStyle: "",
    lineWidth: 0,
    imageSmoothingEnabled: true,
  };
  const handler: ProxyHandler<Record<string, unknown>> = {
    get(target, prop: string) {
      if (prop === "globalAlpha") return alpha;
      if (prop in target) return target[prop];
      // Any unknown 2D-context method is a recorded no-op (gradients return self).
      return (..._args: unknown[]) => undefined;
    },
    set(target, prop: string, value) {
      if (prop === "globalAlpha") {
        alpha = value as number;
        rec.alphas.push(alpha);
        return true;
      }
      target[prop] = value;
      return true;
    },
  };
  return new Proxy(base, handler) as unknown as CanvasRenderingContext2D;
}

const origDocument = globalThis.document;
const origWindow = globalThis.window;
let sharedRec: Recorder;

beforeEach(() => {
  sharedRec = { rects: [], alphas: [], clears: 0, clips: 0, paths: [] };
  const tileCtx = makeRecordingCtx(sharedRec);
  globalThis.document = {
    documentElement: { dataset: {} },
    createElement: vi.fn(() => ({
      width: 0,
      height: 0,
      getContext: vi.fn(() => tileCtx),
    })),
  } as unknown as Document;
  globalThis.window = { devicePixelRatio: 1 } as unknown as Window & typeof globalThis;
});

afterAll(() => {
  globalThis.document = origDocument;
  globalThis.window = origWindow;
});

function rect(x: number, w: number): RenderCommand {
  return { type: "DrawRect", x, y: 0, w, h: 40, color: "#000" } as RenderCommand;
}

function horizonDisplayList(commands: RenderCommand[], width: number): DisplayList {
  return { commands, width, height: 80 } as DisplayList;
}

function paintViewport(cache: TileCache, displayList: DisplayList): Recorder {
  const mainCtx = makeRecordingCtx(sharedRec);
  const canvas = {
    width: 256,
    height: 256,
    getContext: vi.fn(() => mainCtx),
  } as unknown as HTMLCanvasElement;
  cache.paintFrame({
    canvas,
    displayList,
    scrollX: 0,
    scrollY: 0,
    zoom: 1,
    version: 1,
    glyphAtlas: null,
    viewMode: "horizon",
  });
  return sharedRec;
}

describe("TileCache horizon bucketing", () => {
  it("retains unaffected page tiles for a changed system, including when the numeric UI version catches up", () => {
    const cache = new TileCache(256);
    const reconstructor = new PatchReconstructor();
    const canvas = {
      width: 1024,
      height: 512,
      getContext: vi.fn(() => makeRecordingCtx(sharedRec)),
    } as unknown as HTMLCanvasElement;
    const fresh = (x: number): DisplayList => ({
      width: 1200,
      height: 1200,
      commands: [{ type: "DrawRect", x, y: 100, w: 40, h: 40, color: "#000" }],
    });
    const patch: PatchFrame = {
      width: 1200,
      height: 1200,
      galleyOffsetY: 0,
      pages: [
        { pageNumber: 1, systemIndices: [0], yOffset: 0, height: 600 },
        { pageNumber: 2, systemIndices: [1], yOffset: 600, height: 600 },
      ],
      prefix: { commands: [], width: 1200, height: 1200 },
      overlay: { commands: [], width: 1200, height: 1200 },
      placements: [{ kind: "fresh", segment: fresh(20) }],
    };
    const paint = (displayList: DisplayList, version = 1, zoom = 1) =>
      cache.paintFrame({
        canvas,
        displayList,
        scrollX: 0,
        scrollY: 0,
        zoom,
        version,
        glyphAtlas: null,
        viewMode: "page",
        pageStackGap: 80,
        paperFill: null,
      });
    paint(reconstructor.apply({ kind: "patch", patch }));
    const initialTiles = cache.tilesRendered;
    const changed = reconstructor.apply({
      kind: "patch",
      patch: { ...patch, placements: [{ kind: "fresh", segment: fresh(600) }] },
    });
    paint(changed);
    expect(cache.tilesRendered).toBe(2);
    expect(cache.tilesCached).toBe(initialTiles - 2);
    expect(sharedRec.rects.some((entry) => entry.x === 600)).toBe(true);
    paint(changed, 2);
    expect(cache.tilesRendered).toBe(0);
    paint(changed, 2, 0.8);
    expect(cache.tilesRendered).toBeGreaterThan(2);
    paint({ ...changed, commands: changed.commands }, 3, 0.8);
    expect(cache.tilesRendered).toBeGreaterThan(2);
  });

  it("shares the direct paint's page split with the tile cache for a published frame", () => {
    const reconstructor = new PatchReconstructor();
    const pages = [
      { pageNumber: 1, systemIndices: [0], yOffset: 0, height: 300 },
      { pageNumber: 2, systemIndices: [1], yOffset: 300, height: 300 },
    ];
    const segment = (y: number): DisplayList => ({
      width: 256,
      height: 600,
      commands: [{ type: "DrawRect", x: 20, y, w: 40, h: 40, color: "#000" }],
    });
    const published = reconstructor.apply({
      kind: "patch",
      patch: {
        width: 256,
        height: 600,
        galleyOffsetY: 0,
        pages,
        prefix: { commands: [], width: 256, height: 600 },
        overlay: { commands: [], width: 256, height: 600 },
        placements: [
          { kind: "fresh", segment: segment(100) },
          { kind: "fresh", segment: segment(400) },
        ],
      },
    });
    // Direct multi-page paint (repaintCanvas) splits first; another frame,
    // such as a click overlay or export, may be split before the tiles paint.
    const direct = splitCommandsByPage(published);
    splitCommandsByPage({
      width: 256,
      height: 600,
      pages: [{ pageNumber: 1, systemIndices: [0, 1], yOffset: 0, height: 600 }],
      commands: [{ type: "DrawRect", x: 20, y: 50, w: 40, h: 40, color: "#000" }],
    });
    const cache = new TileCache(256);
    cache.paintFrame({
      canvas: {
        width: 256,
        height: 256,
        getContext: vi.fn(() => makeRecordingCtx(sharedRec)),
      } as unknown as HTMLCanvasElement,
      displayList: published,
      scrollX: 0,
      scrollY: 0,
      zoom: 1,
      version: 1,
      glyphAtlas: null,
      viewMode: "page",
      pageStackGap: 80,
      paperFill: null,
    });
    const tilePages = (cache as unknown as { pageCommands: RenderCommand[][] }).pageCommands;
    expect(tilePages).toHaveLength(2);
    tilePages.forEach((commands, index) => expect(commands).toBe(direct[index]!.commands));
  });

  it("skips sheets that do not overlap a page tile", () => {
    const cache = new TileCache(256);
    const pages = [
      { pageNumber: 1, systemIndices: [0], yOffset: 0, height: 200 },
      { pageNumber: 2, systemIndices: [1], yOffset: 200, height: 400 },
    ];
    const displayList: DisplayList = {
      width: 256,
      height: 600,
      pages,
      commands: [
        { type: "DrawRect", x: 20, y: 100, w: 40, h: 40, color: "#000" },
        { type: "DrawRect", x: 20, y: 500, w: 40, h: 40, color: "#000" },
      ],
    };
    const canvas = {
      width: 256,
      height: 256,
      getContext: vi.fn(() => makeRecordingCtx(sharedRec)),
    } as unknown as HTMLCanvasElement;
    cache.paintFrame({
      canvas,
      displayList,
      scrollX: 0,
      scrollY: 0,
      zoom: 1,
      version: 1,
      glyphAtlas: null,
      viewMode: "page",
      pageStackGap: 400,
      paperFill: null,
    });
    // Visible tile rows end at y=512 (+ cull margin); page 2 starts at 600 after the gap.
    expect(sharedRec.rects.filter((entry) => entry.w === 40)).toEqual([{ x: 20, y: 100, w: 40, h: 40 }]);
    expect(sharedRec.paths.some((path) => path.y === 600)).toBe(false);
  });

  it("re-renders only horizon tiles touching a changed retained layer and paints from layer indices", () => {
    const cache = new TileCache(256);
    const reconstructor = new PatchReconstructor();
    const canvas = {
      width: 1024,
      height: 256,
      getContext: vi.fn(() => makeRecordingCtx(sharedRec)),
    } as unknown as HTMLCanvasElement;
    const system = (x: number, color = "#000"): DisplayList => ({
      width: 1024,
      height: 200,
      commands: [{ type: "DrawRect", x, y: 60, w: 40, h: 40, color }],
    });
    const patch: PatchFrame = {
      width: 1024,
      height: 200,
      galleyOffsetY: 0,
      pages: [],
      prefix: { commands: [], width: 1024, height: 200 },
      overlay: { commands: [], width: 1024, height: 200 },
      placements: [
        { kind: "fresh", segment: system(20) },
        { kind: "fresh", segment: system(800) },
      ],
    };
    const paint = (displayList: DisplayList, version: number) =>
      cache.paintFrame({
        canvas,
        displayList,
        scrollX: 0,
        scrollY: 0,
        zoom: 1,
        version,
        glyphAtlas: null,
        viewMode: "horizon",
        paperFill: null,
      });
    // Horizon frames defer flattening; layer painting must not depend on it.
    const first = reconstructor.apply({ kind: "patch", patch }, true);
    paint(first, 1);
    const initialTiles = cache.tilesRendered;
    expect(sharedRec.rects.filter((entry) => entry.w === 40).map((entry) => entry.x)).toEqual([20, 800]);
    sharedRec.rects = [];
    const changed = reconstructor.apply(
      {
        kind: "patch",
        patch: {
          ...patch,
          placements: [
            { kind: "reuse", prevIndex: 0, dx: 0, dy: 0 },
            { kind: "fresh", segment: system(820, "#f00") },
          ],
        },
      },
      true,
    );
    paint(changed, 2);
    expect(cache.tilesRendered).toBe(1);
    expect(cache.tilesCached).toBe(initialTiles - 1);
    expect(sharedRec.rects.filter((entry) => entry.w === 40).map((entry) => entry.x)).toEqual([820]);
  });
  it("includes visible knockouts in horizon buckets but excludes distant masks", () => {
    const near: RenderCommand = { type: "EraseRect", x: 20, y: 0, w: 30, h: 40 };
    const far: RenderCommand = { ...near, x: 5000 };
    const rec = paintViewport(new TileCache(), horizonDisplayList([rect(0, 100), near, far, rect(25, 5)], 6000));
    expect(rec.clips).toBeGreaterThan(0);
    expect(rec.paths.some((path) => path.x === 20 && path.w === 30)).toBe(true);
    expect(rec.paths.some((path) => path.x === 5000)).toBe(false);
    expect(rec.rects.some((path) => path.x === 25 && path.w === 5)).toBe(true);
    expect(rec.rects.some((path) => path.x === 20 && path.w === 30)).toBe(false);
  });

  it("paints commands inside the visible band and culls distant ones", () => {
    // A rect near the origin (visible) and one ~5000px away (off-screen for a
    // 256px viewport at zoom 1). Only the near rect should be painted.
    const near = rect(20, 30);
    const far = rect(5000, 30);
    const cache = new TileCache();
    const rec = paintViewport(cache, horizonDisplayList([near, far], 6000));

    expect(rec.rects.some((r) => r.x === 20 && r.w === 30)).toBe(true);
    expect(rec.rects.some((r) => r.x === 5000)).toBe(false);
  });

  it("does not scan every command per tile (band culling, not full-list)", () => {
    // Thousands of rects spread across a very wide horizon score; only the
    // handful overlapping the visible band should ever be painted.
    const commands: RenderCommand[] = [];
    for (let i = 0; i < 2000; i++) commands.push(rect(i * 100, 20));
    const cache = new TileCache();
    const rec = paintViewport(cache, horizonDisplayList(commands, 200_000));

    // Visible content for cols 0..1 spans ~0..1024 content px → far fewer than
    // the full 2000 commands should be painted.
    expect(rec.rects.length).toBeGreaterThan(0);
    expect(rec.rects.length).toBeLessThan(60);
    // Nothing from the far end of the score should appear.
    expect(rec.rects.some((r) => r.x > 5000)).toBe(false);
  });

  it("preserves SetOpacity (order-dependent global state) in every band", () => {
    // SetOpacity has no position; it must still be applied for tiles whose band
    // is far from index 0, so reduced-opacity expansion content renders dimmed.
    const setOpacity: RenderCommand = { type: "SetOpacity", opacity: 0.4 } as RenderCommand;
    const farRect = rect(4000, 30);
    const cache = new TileCache();

    // Scroll so the far rect's band is visible.
    const mainCtx = makeRecordingCtx(sharedRec);
    const canvas = {
      width: 256,
      height: 256,
      getContext: vi.fn(() => mainCtx),
    } as unknown as HTMLCanvasElement;
    cache.paintFrame({
      canvas,
      displayList: horizonDisplayList([setOpacity, farRect], 6000),
      scrollX: 3950,
      scrollY: 0,
      zoom: 1,
      version: 1,
      glyphAtlas: null,
      viewMode: "horizon",
    });

    expect(sharedRec.rects.some((r) => r.x === 4000)).toBe(true);
    expect(sharedRec.alphas).toContain(0.4);
  });

  it("clears the destination before painting a transparent canvas background", () => {
    const cache = new TileCache();
    paintViewport(cache, horizonDisplayList([rect(20, 30)], 6000));
    paintViewport(cache, horizonDisplayList([rect(40, 30)], 6000));

    expect(sharedRec.clears).toBe(2);
  });

  it("refreshes rendered content for a new display-list version while retaining unchanged tiles", () => {
    const cache = new TileCache();
    const canvas = {
      width: 256,
      height: 256,
      getContext: vi.fn(() => makeRecordingCtx(sharedRec)),
    } as unknown as HTMLCanvasElement;
    const initial = horizonDisplayList([rect(20, 30)], 6000);

    cache.paintFrame({
      canvas,
      displayList: initial,
      scrollX: 0,
      scrollY: 0,
      zoom: 1,
      version: 1,
      glyphAtlas: null,
      viewMode: "horizon",
    });
    cache.paintFrame({
      canvas,
      displayList: initial,
      scrollX: 0,
      scrollY: 0,
      zoom: 1,
      version: 1,
      glyphAtlas: null,
      viewMode: "horizon",
    });
    expect(cache.tilesRendered).toBe(0);
    expect(cache.tilesCached).toBeGreaterThan(0);

    cache.paintFrame({
      canvas,
      displayList: horizonDisplayList([rect(80, 30)], 6000),
      scrollX: 0,
      scrollY: 0,
      zoom: 1,
      version: 2,
      glyphAtlas: null,
      viewMode: "horizon",
    });

    expect(cache.tilesRendered).toBeGreaterThan(0);
    expect(sharedRec.rects.some((entry) => entry.x === 80 && entry.w === 30)).toBe(true);
  });

  it("does not show stale grouping content while a published WASM list still has the prior UI version", () => {
    const cache = new TileCache();
    const canvas = {
      width: 256,
      height: 256,
      getContext: vi.fn(() => makeRecordingCtx(sharedRec)),
    } as unknown as HTMLCanvasElement;
    const paint = (displayList: DisplayList) =>
      cache.paintFrame({
        canvas,
        displayList,
        scrollX: 0,
        scrollY: 0,
        zoom: 1,
        version: 7,
        glyphAtlas: null,
        viewMode: "horizon",
      });

    // The first rectangle represents the old left-of-staff grouping symbol.
    paint(horizonDisplayList([rect(20, 30)], 6000));
    paint(horizonDisplayList([rect(80, 30)], 6000));

    expect(cache.tilesRendered).toBeGreaterThan(0);
    expect(sharedRec.rects.some((entry) => entry.x === 80 && entry.w === 30)).toBe(true);
  });

  it("keeps retained tile memory within the device-pixel budget", () => {
    globalThis.window = { devicePixelRatio: 2 } as unknown as Window & typeof globalThis;
    const cache = new TileCache();
    const canvas = {
      width: 10_000,
      height: 10_000,
      getContext: vi.fn(() => makeRecordingCtx(sharedRec)),
    } as unknown as HTMLCanvasElement;

    expect(cache.canCacheViewport(canvas, 0, 0, 1)).toBe(false);
    expect(cache.cachedTileCount).toBeLessThanOrEqual(64);
  });

  it("evicts distant tiles before touching tiles in the visible viewport", () => {
    const tileSize = 2048;
    const cache = new TileCache(tileSize);
    const canvas = {
      width: 256,
      height: 256,
      getContext: vi.fn(() => makeRecordingCtx(sharedRec)),
    } as unknown as HTMLCanvasElement;
    const displayList = horizonDisplayList([rect(0, 30), rect(99_900, 30)], 100_000);

    for (let position = 0; position < 20; position++) {
      cache.paintFrame({
        canvas,
        displayList,
        scrollX: position * tileSize * 3,
        scrollY: 0,
        zoom: 1,
        version: 1,
        glyphAtlas: null,
        viewMode: "horizon",
      });
    }

    cache.paintFrame({
      canvas,
      displayList,
      scrollX: 19 * tileSize * 3,
      scrollY: 0,
      zoom: 1,
      version: 1,
      glyphAtlas: null,
      viewMode: "horizon",
    });

    expect(cache.cachedTileCount).toBeGreaterThan(0);
    expect(cache.hasPendingTiles).toBe(false);
    expect(cache.tilesRendered).toBe(0);
    expect(cache.cachedTileCount).toBeLessThanOrEqual(16);
    expect(cache.canCacheViewport(canvas, 0, 0, 1)).toBe(true);
  });
});
