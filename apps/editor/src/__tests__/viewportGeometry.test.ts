import { describe, it, expect } from "vitest";
import type { DisplayList } from "@viritura/renderer";
import { scorePageFrame } from "../components/ScoreCanvas/imperativeHandle";
import {
  computePagePlacements,
  placementCommandOffset,
  visualToEngineCoords,
  SPREAD_ROW_GAP,
  PAGE_STACK_GAP,
  computeReaderContentSize,
  computeReaderScreenFrames,
  clampReaderScreenScrollY,
} from "../components/ScoreCanvas/viewportGeometry";

const PAGE_W = 800;

/** Build a display list with `n` pages laid out vertically in engine coords. */
function makeDisplayList(heights: number[]): DisplayList {
  let yOffset = 0;
  const pages = heights.map((height, i) => {
    const page = { pageNumber: i + 1, systemIndices: [], yOffset, height };
    yOffset += height; // engine pages stack tight (no gap) at their yOffset
    return page;
  });
  return {
    commands: [],
    width: PAGE_W,
    height: yOffset,
    pages,
  };
}

describe("computePagePlacements", () => {
  it("auto-detects a reflowed cover and keeps painting, hit testing, and screen frames aligned", () => {
    const dl = makeDisplayList([1000, 1000, 1000, 1000]);
    dl.pages![1]!.systemIndices = [0];
    dl.pages![2]!.systemIndices = [1];
    const placements = computePagePlacements(dl, "reader-spread");
    expect(placements.map((page) => page.x)).toEqual([800, 1720, 2520, 3440]);
    expect(scorePageFrame(dl, "reader-spread", 0)).toEqual({ x: 0, y: 0, width: 1600, height: 1000 });
    expect(scorePageFrame(dl, "reader-spread", 1)).toEqual(scorePageFrame(dl, "reader-spread", 2));
    expect(scorePageFrame(dl, "reader-spread", 3)?.width).toBe(1600);
    expect(computeReaderContentSize(dl, "reader-spread").width).toBe(5040);
    expect(visualToEngineCoords(placements[1]!.x + 25, 30, dl, "reader-spread")).toEqual({
      engineX: 25,
      engineY: 1030,
    });
    expect(visualToEngineCoords(100, 30, dl, "reader-spread")).toBeNull();

    // Reflow now fits music on the first page: Auto must stop offsetting.
    dl.pages![0]!.systemIndices = [0];
    expect(computePagePlacements(dl, "reader-spread")[0]!.x).toBe(0);
  });

  it("honors cover overrides regardless of reflowed page contents", () => {
    const dl = makeDisplayList([1000, 1000]);
    dl.pages![0]!.systemIndices = [0];
    dl.pages![1]!.systemIndices = [1];
    dl.readerCoverPage = "on";
    expect(computePagePlacements(dl, "reader-spread")[0]!.x).toBe(PAGE_W);
    dl.pages![0]!.systemIndices = [];
    dl.readerCoverPage = "off";
    expect(computePagePlacements(dl, "reader-spread").map((page) => page.x)).toEqual([0, PAGE_W]);
    expect(scorePageFrame(dl, "reader-spread", 0)).toEqual(scorePageFrame(dl, "reader-spread", 1));
  });

  it("pairs reader columns from the first screen and uses the same transform for hit testing", () => {
    const dl = makeDisplayList([1000, 1000, 1000, 1000, 1000]);
    const placements = computePagePlacements(dl, "reader-spread");
    expect(placements[0]!.x).toBe(0);
    expect(placements[1]!.x).toBe(PAGE_W);
    const third = placements[2]!;
    expect(third.x).toBeGreaterThan(PAGE_W * 2);
    expect(visualToEngineCoords(third.x + 50, 60, dl, "reader-spread")).toEqual({
      engineX: 50,
      engineY: third.engineYOffset + 60,
    });
    expect(computeReaderContentSize(dl, "reader-spread").width).toBeGreaterThan(placements[4]!.x + PAGE_W);
  });

  it("extends explicit-size reader frames through measured vertical overflow", () => {
    const dl = makeDisplayList([1000]);
    dl.readerVerticalPan = true;
    dl.readerOverflowSpPx = 2;
    dl.pageOverflows = [{ pageNumber: 0, topOverflowSp: 10, bottomOverflowSp: 15 }];

    const placement = computePagePlacements(dl, "reader-page")[0]!;
    expect(placement).toMatchObject({ y: 0, height: 1050, engineYOffset: -20 });
    expect(placementCommandOffset(placement)).toEqual({ dx: 0, dy: 20 });
    expect(visualToEngineCoords(10, 20, dl, "reader-page")).toEqual({ engineX: 10, engineY: 0 });
    expect(computeReaderContentSize(dl, "reader-page").height).toBe(1050);
  });

  it("restricts vertical movement to the overflow of the current reader screen", () => {
    const dl = makeDisplayList([600, 600, 600, 600, 600]);
    dl.readerCoverPage = "on";
    dl.readerVerticalPan = true;
    dl.readerOverflowSpPx = 2;
    dl.pageOverflows = [{ pageNumber: 2, topOverflowSp: 5, bottomOverflowSp: 15 }];
    const frames = computeReaderScreenFrames(dl, "reader-spread");
    const viewport = { width: 1600, height: 630 };
    const insets = { left: 0, right: 0, top: 10, bottom: 20 };
    const at = (x: number, y: number) => clampReaderScreenScrollY(frames, { x, y, zoom: 1 }, viewport, insets);

    expect(frames.map((frame) => frame.height)).toEqual([600, 640, 600]);
    expect(at(0, 100)).toBe(-10);
    expect(at(1720, -100)).toBe(-10);
    expect(at(1720, 100)).toBe(30);
    expect(at(3440, 30)).toBe(-10);
  });

  it("keeps a vertical galley in raw engine coordinates without paper gaps", () => {
    const dl = makeDisplayList([10000]);
    const placement = computePagePlacements(dl, "reader-scroll")[0]!;
    expect(placementCommandOffset(placement)).toEqual({ dx: 0, dy: 0 });
    expect(computeReaderContentSize(dl, "reader-scroll")).toEqual({ width: PAGE_W, height: 10000 });
  });

  it("returns [] for horizon (one continuous galley)", () => {
    const dl = makeDisplayList([1000, 1000]);
    expect(computePagePlacements(dl, "horizon")).toEqual([]);
  });

  it("returns [] when the display list has no page metadata", () => {
    const dl: DisplayList = { commands: [], width: PAGE_W, height: 1000 };
    expect(computePagePlacements(dl, "page")).toEqual([]);
    expect(computePagePlacements(dl, "spread")).toEqual([]);
    expect(computePagePlacements(dl, "spread-h")).toEqual([]);
  });

  describe("page view (vertical stack)", () => {
    it("stacks pages with PAGE_STACK_GAP between them", () => {
      const dl = makeDisplayList([1000, 1200, 900]);
      const placements = computePagePlacements(dl, "page");
      // x is always 0 in page view; y = engine yOffset + i * gap.
      expect(placements.map((p) => p.x)).toEqual([0, 0, 0]);
      expect(placements[0]!.y).toBe(0); // yOffset 0 + 0*gap
      expect(placements[1]!.y).toBe(1000 + 1 * PAGE_STACK_GAP); // yOffset 1000 + gap
      expect(placements[2]!.y).toBe(2200 + 2 * PAGE_STACK_GAP); // yOffset 2200 + 2*gap
    });

    it("command offset cancels the engine yOffset, leaving i*gap", () => {
      const dl = makeDisplayList([1000, 1200]);
      const placements = computePagePlacements(dl, "page");
      expect(placementCommandOffset(placements[0]!)).toEqual({ dx: 0, dy: 0 });
      expect(placementCommandOffset(placements[1]!)).toEqual({ dx: 0, dy: PAGE_STACK_GAP });
    });
  });

  describe("spread view (book fold, vertical rows)", () => {
    it("opens page 0 on the right (recto) and pairs subsequent pages left/right", () => {
      const dl = makeDisplayList([1000, 1000, 1000, 1000, 1000]);
      const placements = computePagePlacements(dl, "spread");
      // Page 0 alone on the right; pages 1/2 a row; pages 3/4 next row.
      expect(placements[0]!.x).toBe(PAGE_W); // recto (right)
      expect(placements[1]!.x).toBe(0); // verso (left)
      expect(placements[2]!.x).toBe(PAGE_W); // recto (right)
      expect(placements[3]!.x).toBe(0);
      expect(placements[4]!.x).toBe(PAGE_W);
    });

    it("advances row Y after the cover and after each right page", () => {
      const dl = makeDisplayList([1000, 1000, 1000]);
      const placements = computePagePlacements(dl, "spread");
      const row0 = 0;
      const row1 = 1000 + SPREAD_ROW_GAP;
      expect(placements[0]!.y).toBe(row0); // cover row
      expect(placements[1]!.y).toBe(row1); // pair row (left)
      expect(placements[2]!.y).toBe(row1); // pair row (right) — same row
    });
  });

  describe("spread-h view (horizontal spreads)", () => {
    it("places page 0 on the right then advances horizontally per spread", () => {
      const dl = makeDisplayList([1000, 1000, 1000]);
      const placements = computePagePlacements(dl, "spread-h");
      // All pages share y=0 (single horizontal band).
      expect(placements.every((p) => p.y === 0)).toBe(true);
      expect(placements[0]!.x).toBe(PAGE_W); // cover on right of first spread
      expect(placements[1]!.x).toBeGreaterThan(0); // next spread, left page
      expect(placements[2]!.x).toBeGreaterThan(placements[1]!.x); // right of next spread
    });
  });
});

describe("visualToEngineCoords round-trips through placements", () => {
  it("inverts the spread placement transform for a point inside a page", () => {
    const dl = makeDisplayList([1000, 1000, 1000]);
    const placements = computePagePlacements(dl, "spread");
    // Pick page 2 (right page of the pair) and a point 30px into it.
    const p = placements[2]!;
    const { dx, dy } = placementCommandOffset(p);
    const visualX = p.x + 30;
    const visualY = p.y + 40;
    const eng = visualToEngineCoords(visualX, visualY, dl, "spread");
    expect(eng).not.toBeNull();
    expect(eng!.engineX).toBe(visualX - dx);
    expect(eng!.engineY).toBe(visualY - dy);
    // Engine X is page-local; engine Y lands within the page's engine band.
    expect(eng!.engineX).toBe(30);
    expect(eng!.engineY).toBe(p.engineYOffset + 40);
  });

  it("returns null for a point outside every page in spread view", () => {
    const dl = makeDisplayList([1000, 1000]);
    // Far below all pages.
    expect(visualToEngineCoords(50, 999_999, dl, "spread")).toBeNull();
  });

  it("identity in horizon view", () => {
    const dl = makeDisplayList([1000, 1000]);
    expect(visualToEngineCoords(123, 456, dl, "horizon")).toEqual({ engineX: 123, engineY: 456 });
  });

  it("maps multi-page page view Y back through the stack gap", () => {
    const dl = makeDisplayList([1000, 1000]);
    const placements = computePagePlacements(dl, "page");
    const p = placements[1]!;
    const visualY = p.y + 25;
    const eng = visualToEngineCoords(10, visualY, dl, "page");
    expect(eng).not.toBeNull();
    expect(eng!.engineX).toBe(10);
    expect(eng!.engineY).toBe(p.engineYOffset + 25);
  });
});
