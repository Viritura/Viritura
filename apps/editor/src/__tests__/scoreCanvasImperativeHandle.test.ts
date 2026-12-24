import { describe, expect, it, vi } from "vitest";
import type { Score } from "@viritura/core";
import type { DisplayList, MeasureBounds } from "@viritura/renderer";

import {
  buildScoreCanvasHandle,
  centeredScrollPosition,
  fitScoreView,
  measureVisualPosition,
  scrollToMeasure,
} from "../components/ScoreCanvas/imperativeHandle";
import { clickFollowScroll, clickFrameClip } from "../components/ScoreCanvas/clickViewport";
import { measuresInViewport } from "../components/ScoreCanvas/viewportMeasure";
import { resolveJumpBarNavigationQuery } from "../jumpBar";

function measure(index: number, x: number, y: number): MeasureBounds {
  return {
    index,
    partIndex: 0,
    staffIndex: 0,
    x,
    y,
    width: 200,
    height: 48,
    prefixWidth: 0,
    totalBeats: 4,
    beatAnchors: [],
  };
}

const displayList: DisplayList = {
  commands: [],
  width: 600,
  height: 1800,
  pages: [
    { pageNumber: 1, systemIndices: [0], yOffset: 0, height: 800 },
    { pageNumber: 2, systemIndices: [1], yOffset: 1000, height: 800 },
  ],
  measureBounds: [measure(124, 150, 1100)],
};

describe("current viewport page", () => {
  it("centers single-column reader turns and preserves zoom for imperative fitting", () => {
    const container = document.createElement("div");
    Object.defineProperties(container, { clientWidth: { value: 400 }, clientHeight: { value: 200 } });
    const setZoom = vi.fn();
    const setScroll = vi.fn();
    const handle = buildScoreCanvasHandle({
      setZoom,
      setScroll,
      restoreViewport: () => {},
      resetViewport: () => {},
      scoreDefinitions: [],
      selectedScoreIndex: 0,
      viewport: { zoom: 0.5, scrollX: 0, scrollY: 0 },
      displayListRef: { current: displayList },
      spatialIndexRef: { current: null },
      canvasRef: { current: null },
      containerRef: { current: container },
      docScoreRef: { current: null },
      viewMode: "page",
      readerResponsive: true,
    });
    handle.fitPage();
    expect(setZoom).not.toHaveBeenCalled();
    handle.scrollToPage(1);
    expect(setScroll).toHaveBeenLastCalledWith(-100, 1280);
  });

  it("follows the current galley system vertically without moving horizontally", () => {
    const next = clickFollowScroll({
      displayList,
      position: { measureIndex: 124, beat: 0 },
      page: 0,
      viewMode: "reader-scroll",
      viewport: { zoom: 1, scrollX: 42, scrollY: 0 },
      width: 600,
      height: 400,
    });
    expect(next).toEqual({ x: 42, y: 924 });
  });

  it.each([
    { measureIndex: 0, scrollY: 1500, expectedY: -20 },
    { measureIndex: 1, scrollY: 0, expectedY: 1420 },
  ])("keeps galley following inside the score at measure $measureIndex", ({ measureIndex, scrollY, expectedY }) => {
    const galley: DisplayList = {
      ...displayList,
      width: 760,
      height: 2000,
      pages: [{ pageNumber: 1, systemIndices: [0, 1], yOffset: 0, height: 2000 }],
      measureBounds: [measure(0, 30, 40), measure(1, 30, 1930)],
    };
    expect(
      clickFollowScroll({
        displayList: galley,
        position: { measureIndex, beat: 0 },
        page: 0,
        viewMode: "reader-scroll",
        viewport: { zoom: 1, scrollX: -20, scrollY },
        width: 800,
        height: 600,
        safeArea: { left: 20, right: 20, top: 20, bottom: 20 },
      }),
    ).toEqual({ x: -20, y: expectedY });
  });

  it.each([
    { viewMode: "page" as const, scrollX: 0, scrollY: 1100, expected: 1 },
    { viewMode: "spread" as const, scrollX: 0, scrollY: 900, expected: 1 },
    { viewMode: "spread-h" as const, scrollX: 1320, scrollY: 0, expected: 1 },
    { viewMode: "horizon" as const, scrollX: 1320, scrollY: 1100, expected: 0 },
  ])("uses the displayed page geometry in $viewMode", ({ viewMode, scrollX, scrollY, expected }) => {
    const container = document.createElement("div");
    Object.defineProperties(container, { clientWidth: { value: 400 }, clientHeight: { value: 200 } });
    const handle = buildScoreCanvasHandle({
      setZoom: () => {},
      setScroll: () => {},
      restoreViewport: () => {},
      resetViewport: () => {},
      scoreDefinitions: [],
      selectedScoreIndex: 0,
      viewport: { zoom: 2, scrollX, scrollY },
      displayListRef: { current: displayList },
      spatialIndexRef: { current: null },
      canvasRef: { current: null },
      containerRef: { current: container },
      docScoreRef: { current: null },
      viewMode,
    });
    expect(handle.getCurrentPageIndex()).toBe(expected);
  });
});

describe("view fitting", () => {
  function fit(layout: DisplayList, viewMode: "page" | "spread" | "spread-h" | "horizon", scrollX = 0, scrollY = 0) {
    const container = document.createElement("div");
    Object.defineProperties(container, { clientWidth: { value: 800 }, clientHeight: { value: 600 } });
    const setZoom = vi.fn();
    const setScroll = vi.fn();
    fitScoreView({
      displayList: layout,
      container,
      viewport: { zoom: 1, scrollX, scrollY },
      viewMode,
      setZoom,
      setScroll,
      safeArea: { top: 12, bottom: 60 },
    });
    return { setZoom, setScroll };
  }

  it("fits Horizon height without shrinking to the full strip width or requiring pages", () => {
    const { setZoom, setScroll } = fit({ commands: [], width: 50000, height: 400 }, "horizon", 3000);
    expect(setZoom).toHaveBeenCalledWith(1.2);
    expect(setScroll).toHaveBeenCalledWith(3000, -30);
  });

  it("fits a single page rather than the full page stack", () => {
    expect(fit(displayList, "page").setZoom).toHaveBeenCalledWith(0.6);
  });

  it("centers responsive pages without changing the zoom they were sized from", () => {
    const container = document.createElement("div");
    Object.defineProperties(container, { clientWidth: { value: 800 }, clientHeight: { value: 600 } });
    const setZoom = vi.fn();
    const setScroll = vi.fn();
    fitScoreView({
      displayList,
      container,
      viewport: { zoom: 1, scrollX: 0, scrollY: 0 },
      viewMode: "page",
      setZoom,
      setScroll,
      safeArea: { top: 12, bottom: 60 },
      preserveZoom: true,
    });
    expect(setZoom).not.toHaveBeenCalled();
    expect(setScroll).toHaveBeenCalledWith(-100, 124);
  });

  it.each(["spread", "spread-h"] as const)("fits the current paired frame in %s", (mode) => {
    const layout: DisplayList = {
      ...displayList,
      pages: [...displayList.pages!, { pageNumber: 3, systemIndices: [2], yOffset: 2000, height: 800 }],
    };
    const { setZoom, setScroll } = fit(layout, mode, mode === "spread-h" ? 1320 : 0, mode === "spread" ? 880 : 0);
    expect(setZoom).toHaveBeenCalledWith(0.6);
    const [x, y] = setScroll.mock.calls[0]!;
    expect(x).toBeCloseTo(mode === "spread-h" ? 1253.3333 : -66.6667);
    expect(y).toBeCloseTo(mode === "spread" ? 820 : -60);
  });

  it.each(["spread", "spread-h"] as const)("reserves space for two pages on the opening %s frame", (mode) => {
    const { setZoom } = fit(displayList, mode);
    expect(setZoom).toHaveBeenCalledWith(0.6);
  });

  it.each(["page", "spread", "spread-h"] as const)("centers the selected %s frame", (viewMode) => {
    const layout: DisplayList = {
      ...displayList,
      pages: [...displayList.pages!, { pageNumber: 3, systemIndices: [2], yOffset: 2000, height: 800 }],
    };
    const result = clickFollowScroll({
      displayList: layout,
      position: { measureIndex: 124, beat: 0 },
      page: 1,
      viewMode,
      viewport: { zoom: 0.6, scrollX: 0, scrollY: 0 },
      width: 800,
      height: 600,
      safeArea: { top: 12, bottom: 60 },
    });
    expect(result).not.toBeNull();
    const frameCenterX = viewMode === "page" ? 300 : viewMode === "spread" ? 600 : 1920;
    const frameCenterY = viewMode === "spread-h" ? 400 : viewMode === "spread" ? 1280 : 1480;
    expect((frameCenterX - result!.x) * 0.6).toBeCloseTo(400);
    expect((frameCenterY - result!.y) * 0.6).toBeCloseTo(276);
  });

  it("clips both axes to a centered page frame within the safe area", () => {
    expect(
      clickFrameClip({ width: 400, height: 300 }, 1000, 800, 1, {
        left: 20,
        right: 40,
        top: 10,
        bottom: 30,
      }),
    ).toBe("inset(240px 310px 260px 290px)");
    expect(clickFrameClip({ width: 1200, height: 1000 }, 1000, 800, 1)).toBe("inset(0px 0px 0px 0px)");
  });
});

describe("measureVisualPosition", () => {
  it("uses engine coordinates in Horizon view", () => {
    expect(measureVisualPosition(displayList, 124, "horizon")).toEqual({ x: 250, y: 1124 });
  });

  describe("centeredScrollPosition", () => {
    it("centers the target in the visible canvas area", () => {
      expect(centeredScrollPosition({ x: 900, y: 600 }, 600, 400)).toEqual({ x: 600, y: 400 });
    });

    it("clamps near-origin targets without negative scrolling", () => {
      expect(centeredScrollPosition({ x: 100, y: 80 }, 600, 400)).toEqual({ x: 0, y: 0 });
    });
  });

  it("accounts for the page-stack gap in Page view", () => {
    expect(measureVisualPosition(displayList, 124, "page")).toEqual({ x: 250, y: 1204 });
  });

  it("accounts for page placement in vertical Spread view", () => {
    expect(measureVisualPosition(displayList, 124, "spread")).toEqual({ x: 250, y: 1004 });
  });

  it("uses the measure's system to disambiguate vertically expanded reader pages", () => {
    const expanded: DisplayList = {
      ...displayList,
      readerVerticalPan: true,
      readerOverflowSpPx: 1,
      pageOverflows: [
        { pageNumber: 0, topOverflowSp: 0, bottomOverflowSp: 300 },
        { pageNumber: 1, topOverflowSp: 300, bottomOverflowSp: 0 },
      ],
      measureBounds: [{ ...measure(124, 150, 1100), systemIndex: 1 }],
    };
    expect(measureVisualPosition(expanded, 124, "reader-page")).toEqual({ x: 970, y: 424 });
    expect(
      measuresInViewport(expanded, { x: 900, y: 350, width: 200, height: 150 }, "reader-page")?.visibleMeasureIndices,
    ).toEqual([124]);
  });

  it("returns null when the measure is not in the current display list", () => {
    expect(measureVisualPosition(displayList, 999, "page")).toBeNull();
  });

  it("scrolls a Jump Bar request for m360 to the rest containing it", () => {
    const target = resolveJumpBarNavigationQuery("m360", {
      mnx: { version: 1 },
      global: { measures: Array.from({ length: 370 }, () => ({})) },
      parts: [],
    });
    expect(target?.measureIndex).toBe(359);
    const part: DisplayList = {
      ...displayList,
      measureBounds: [{ ...measure(350, 150, 1100), multimeasureRestCount: 10 }, measure(361, 350, 1100)],
    };
    const container = document.createElement("div");
    Object.defineProperties(container, { clientWidth: { value: 300 }, clientHeight: { value: 400 } });
    const setScroll = vi.fn();
    scrollToMeasure(target!.measureIndex, { current: part }, { current: container }, { zoom: 1 }, "page", setScroll);
    expect(setScroll).toHaveBeenCalledExactlyOnceWith(100, 1004);
    expect(measureVisualPosition(part, 360, "page")).toBeNull();
    expect(measureVisualPosition(part, 361, "page")).toEqual({ x: 450, y: 1204 });
  });
});

describe("measuresInViewport", () => {
  const row: DisplayList = {
    commands: [],
    width: 600,
    height: 1800,
    pages: displayList.pages,
    measureBounds: [measure(0, 0, 100), measure(1, 200, 100), measure(2, 400, 100), measure(3, 0, 1100)],
  };

  it.each(["page", "spread", "horizon"] as const)("inverts scrollToMeasure centering in %s", (viewMode) => {
    for (const index of [0, 1, 2, 3]) {
      const center = measureVisualPosition(row, index, viewMode)!;
      const viewport = { x: center.x - 150, y: center.y - 100, width: 300, height: 200 };
      expect(measuresInViewport(row, viewport, viewMode)?.measureIndex).toBe(index);
    }
  });

  it("picks the nearest measure when the center falls below the system", () => {
    const result = measuresInViewport(row, { x: 250, y: 120, width: 100, height: 100 }, "horizon");
    expect(result).toEqual({
      measureIndex: 1,
      visibleMeasureIndices: [1],
      visibleCursorStaffs: [{ measureIndex: 1, partIndex: 0, staffIndex: 0, staffCount: 1 }],
    });
  });

  it("maps later pages through Page view gaps for visibility", () => {
    const result = measuresInViewport(row, { x: 0, y: 1150, width: 200, height: 100 }, "page");
    expect(result).toEqual({
      measureIndex: 3,
      visibleMeasureIndices: [3],
      visibleCursorStaffs: [{ measureIndex: 3, partIndex: 0, staffIndex: 0, staffCount: 1 }],
    });
  });

  it("reports visible staff slots separately when one measure spans multiple staves", () => {
    const multiStaff: DisplayList = {
      ...row,
      measureBounds: [measure(0, 0, 100), { ...measure(0, 0, 300), staffIndex: 1 }],
    };
    expect(measuresInViewport(multiStaff, { x: 0, y: 100, width: 200, height: 48 }, "horizon")).toEqual({
      measureIndex: 0,
      visibleMeasureIndices: [0],
      visibleCursorStaffs: [{ measureIndex: 0, partIndex: 0, staffIndex: 0, staffCount: 2 }],
    });
  });

  it("breaks distance ties toward the earlier measure", () => {
    expect(measuresInViewport(row, { x: 100, y: 0, width: 200, height: 48 }, "horizon")?.measureIndex).toBe(0);
  });

  it("returns null without measure bounds", () => {
    expect(
      measuresInViewport({ commands: [], width: 0, height: 0 }, { x: 0, y: 0, width: 1, height: 1 }, "page"),
    ).toBeNull();
  });
});

describe("issue reveal", () => {
  function reveal(safeArea: { top?: number; bottom?: number }) {
    const container = document.createElement("div");
    Object.defineProperties(container, { clientWidth: { value: 800 }, clientHeight: { value: 600 } });
    const setScroll = vi.fn();
    const handle = buildScoreCanvasHandle({
      setZoom: () => {},
      setScroll,
      restoreViewport: () => {},
      resetViewport: () => {},
      scoreDefinitions: [],
      selectedScoreIndex: 0,
      viewport: { zoom: 0.5, scrollX: 0, scrollY: 0 },
      displayListRef: { current: displayList },
      spatialIndexRef: { current: null },
      canvasRef: { current: null },
      containerRef: { current: container },
      docScoreRef: { current: { parts: [] } as unknown as Score },
      viewMode: "page",
      safeArea,
    });
    expect(handle.revealIssue({ measureIndex: 124 })).not.toBeNull();
    return setScroll.mock.calls[0]! as [number, number];
  }

  it("centers the passage in the area left uncovered by a bottom-docked panel", () => {
    const [, open] = reveal({ top: 12, bottom: 312 });
    const [, closed] = reveal({ top: 12, bottom: 12 });
    expect((open - closed) * 0.5).toBeCloseTo(150);
  });
});
