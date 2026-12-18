// @vitest-environment happy-dom
import { cleanup, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import type { Score } from "@viritura/core";
import { computeHorizonPaperGeometry, type DisplayList } from "@viritura/renderer";
import { useChordTrackGeometry } from "./useChordTrackGeometry";
import { trackBeatToX } from "./trackGeometry";

afterEach(cleanup);

const score: Score = {
  mnx: { version: 1 },
  global: { measures: [{ time: { count: 6, unit: 8 } }] },
  parts: [],
};
const displayList: DisplayList = {
  commands: [],
  width: 500,
  height: 240,
  measureBounds: [
    {
      index: 0,
      partIndex: 0,
      staffIndex: 0,
      x: 100,
      y: 100,
      width: 300,
      height: 48,
      prefixWidth: 20,
      totalBeats: 3,
      beatAnchors: [
        [0, 120],
        [1, 180],
        [2, 310],
        [3, 400],
      ],
    },
  ],
};

describe("chord entry and drag grid geometry", () => {
  it("reuses geometry for note-only edits and command-only publications, but refreshes changed bounds and meter", () => {
    const chords: [] = [];
    const { result, rerender } = renderHook(
      ({ currentScore, frame }) =>
        useChordTrackGeometry({
          layout: frame,
          paper: computeHorizonPaperGeometry(frame),
          globalMeasures: currentScore.global.measures,
          chords,
          grid: "quarter",
          sticky: true,
          position: "below",
          viewport: { zoom: 1, scrollX: 0, scrollY: 0 },
          safeAreaLeft: 0,
          selectedElementId: null,
          hover: null,
          size: { width: 500, height: 400 },
        }),
      { initialProps: { currentScore: score, frame: displayList } },
    );
    const before = result.current;
    rerender({ currentScore: { ...score, parts: [...score.parts] }, frame: { ...displayList, commands: [] } });
    expect(result.current.system).toBe(before.system);
    expect(result.current.allPoints).toBe(before.allPoints);
    expect(result.current.finePoints).toBe(before.finePoints);
    expect(result.current.beatPoints).toBe(before.beatPoints);
    rerender({
      currentScore: { ...score, global: { measures: [{ time: { count: 3, unit: 4 } }] } },
      frame: { ...displayList, measureBounds: displayList.measureBounds!.map((bound) => ({ ...bound, x: 80 })) },
    });
    expect(result.current.system).not.toBe(before.system);
    expect(result.current.beatPoints.map((point) => point.beat)).toEqual([0, 1, 2]);
  });

  it("shares the bottom status zone without moving the pinned lane when the status bar opens", () => {
    const { result, rerender } = renderHook(
      ({ safeAreaBottom }) =>
        useChordTrackGeometry({
          layout: displayList,
          paper: computeHorizonPaperGeometry(displayList),
          globalMeasures: score.global.measures,
          chords: [],
          grid: "quarter",
          sticky: true,
          position: "below",
          viewport: { zoom: 1, scrollX: 0, scrollY: 0 },
          safeAreaLeft: 0,
          safeAreaTop: 12,
          safeAreaBottom,
          selectedElementId: null,
          hover: null,
          size: { width: 500, height: 200, bottomOverlay: 56 },
        }),
      { initialProps: { safeAreaBottom: 12 } },
    );
    expect(result.current.bottomInset).toBe(12);
    expect(result.current.railY).toBe(138);
    expect(result.current.pinned).toBe(true);
    rerender({ safeAreaBottom: 66 });
    expect(result.current.bottomInset).toBe(12);
    expect(result.current.railY).toBe(138);
  });

  it.each(["above", "below"] as const)(
    "keeps paint and hit geometry aligned while pinning the %s lane vertically",
    (position) => {
      const { result, rerender } = renderHook(
        ({ scrollY, zoom, sticky }) =>
          useChordTrackGeometry({
            layout: displayList,
            paper: computeHorizonPaperGeometry(displayList),
            globalMeasures: score.global.measures,
            chords: [],
            grid: "quarter",
            sticky,
            position,
            viewport: { zoom, scrollX: 20, scrollY },
            safeAreaLeft: 0,
            safeAreaTop: 12,
            safeAreaBottom: 24,
            selectedElementId: null,
            hover: null,
            size: { width: 500, height: 200 },
          }),
        { initialProps: { scrollY: 0, zoom: 1, sticky: true } },
      );
      const paper = computeHorizonPaperGeometry(displayList);
      const natural = position === "above" ? paper.y - 62 : paper.y + paper.height + 12;
      expect(result.current.naturalRailScoreY).toBe(natural);
      expect(result.current.railY).toBe(position === "above" ? 12 : 126);
      expect(result.current.pinned).toBe(true);
      expect(result.current.surfaceStyle.top).toBe(result.current.railY);
      expect(result.current.surfaceStyle.height).toBe(50);
      rerender({ scrollY: 900, zoom: 1, sticky: true });
      expect(result.current.railY).toBe(12);
      expect(result.current.railScoreY - 900).toBe(result.current.railY);
      expect(result.current.allPoints[1]!.x).toBe(180);
      rerender({ scrollY: 0, zoom: 2, sticky: true });
      expect(result.current.railY).toBe(position === "above" ? 12 : 76);
      expect(result.current.railScoreY * 2).toBe(result.current.railY);
      rerender({ scrollY: 900, zoom: 2, sticky: false });
      expect(result.current.railY).toBe((natural - 900) * 2);
      expect(result.current.laneVisible).toBe(false);
      expect(result.current.pinned).toBe(false);
    },
  );

  it("does not mark a naturally visible lane as pinned", () => {
    const { result } = renderHook(() =>
      useChordTrackGeometry({
        layout: displayList,
        paper: computeHorizonPaperGeometry(displayList),
        globalMeasures: score.global.measures,
        chords: [],
        grid: "quarter",
        sticky: true,
        position: "below",
        viewport: { zoom: 1, scrollX: 0, scrollY: 100 },
        safeAreaLeft: 0,
        selectedElementId: null,
        hover: null,
        size: { width: 500, height: 400 },
      }),
    );
    expect(result.current.railY).toBe(result.current.naturalRailScoreY - 100);
    expect(result.current.pinned).toBe(false);
  });

  it("keeps a readable lane on a zoomed-out score without shifting the bar and beat anchors", () => {
    const zoom = 0.2;
    const { result } = renderHook(() =>
      useChordTrackGeometry({
        layout: displayList,
        paper: computeHorizonPaperGeometry(displayList),
        globalMeasures: score.global.measures,
        chords: [],
        grid: "quarter",
        sticky: true,
        position: "above",
        viewport: { zoom, scrollX: 10, scrollY: 0 },
        safeAreaLeft: 0,
        selectedElementId: null,
        hover: null,
        size: { width: 500, height: 400 },
      }),
    );
    const { allPoints, laneZoom, paintSystem, scoreX, surfaceStyle } = result.current;
    expect(surfaceStyle.height).toBeCloseTo(37.5);
    const paintedBeat = trackBeatToX(paintSystem!.measures[0]!, 1) * laneZoom - 10 * zoom;
    expect(paintedBeat).toBeCloseTo(scoreX(allPoints[1]!.x));
    expect(paintedBeat).toBeCloseTo((180 - 10) * zoom);
  });

  it("uses quarter notes rather than compound beats and supplies sixteenth anchors for Alt", () => {
    const { result } = renderHook(() =>
      useChordTrackGeometry({
        layout: displayList,
        paper: computeHorizonPaperGeometry(displayList),
        globalMeasures: score.global.measures,
        chords: [],
        grid: "quarter",
        sticky: true,
        position: "below",
        viewport: { zoom: 1, scrollX: 0, scrollY: 0 },
        safeAreaLeft: 0,
        selectedElementId: null,
        hover: null,
        size: { width: 500, height: 400 },
      }),
    );
    expect(result.current.allPoints.map((point) => point.beat)).toEqual([0, 1, 2]);
    expect(result.current.beatPoints.map((point) => point.beat)).toEqual([0, 1.5]);
    expect(result.current.finePoints.map((point) => point.beat)).toEqual([
      0, 0.25, 0.5, 0.75, 1, 1.25, 1.5, 1.75, 2, 2.25, 2.5, 2.75,
    ]);
    expect(result.current.finePoints[5]!.x).toBe(trackBeatToX(displayList.measureBounds![0]!, 1.25));
    expect(result.current.finePoints[5]!.x).toBe(212.5);
  });
});
