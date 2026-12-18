// @vitest-environment happy-dom
import { useState } from "react";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { Score } from "@viritura/core";
import { TooltipPrimitives } from "@viritura/ui";
import { ChordTrack } from "./ChordTrack";
import { editChordTrackText, moveChordTrackChord, scoreTrackChords } from "./chordTrackEdits";
import type { ChordTrackLayout } from "./types";
import { useChordTrackEditor, type ChordTrackActions } from "./useChordTrackEditor";

const layout: ChordTrackLayout = {
  width: 500,
  measureBounds: [
    {
      index: 0,
      x: 100,
      y: 100,
      width: 300,
      height: 48,
      prefixWidth: 20,
      totalBeats: 4,
      beatAnchors: [
        [0, 130],
        [1, 190],
        [2, 250],
        [3, 310],
        [4, 400],
      ],
    },
  ],
};
const paper = { x: 90, y: 80, width: 320, height: 90 };

let renders = 0;

function Harness({ initial }: { initial: Score }) {
  renders++;
  const [score, setScore] = useState(initial);
  const actions: ChordTrackActions = {
    select: () => true,
    commit(point, text) {
      setScore(editChordTrackText(score, point, text));
      return true;
    },
    move: (source, target) => setScore(moveChordTrackChord(score, source, target)),
    remove: () => true,
  };
  const editing = useChordTrackEditor(score.global.measures, scoreTrackChords(score), actions);
  return (
    <ChordTrack
      layout={layout}
      paper={paper}
      // A fresh viewport object on every render, as hosts that derive it inline pass.
      viewport={{ zoom: 1, scrollX: 0, scrollY: 0 }}
      playhead={null}
      editing={editing}
      selectedElementId={null}
      grid="quarter"
      sticky={false}
      position="above"
      onRevealPoint={vi.fn()}
      onPanBy={vi.fn()}
    />
  );
}

beforeEach(() => {
  renders = 0;
  vi.stubGlobal(
    "ResizeObserver",
    class {
      constructor(private readonly callback: ResizeObserverCallback) {}
      observe(target: Element) {
        this.callback([{ target, contentRect: { width: 500, height: 300 } } as ResizeObserverEntry], this as never);
      }
      disconnect() {}
      unobserve() {}
    },
  );
  const context = new Proxy({} as Record<PropertyKey, unknown>, {
    get: (target, key) => (key in target ? target[key] : () => ({ width: 10 })),
    set: (target, key, value) => {
      target[key] = value;
      return true;
    },
  });
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(context as never);
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

async function settle() {
  for (let i = 0; i < 20; i++) await act(async () => await Promise.resolve());
}

const score: Score = { mnx: { version: 1 }, global: { measures: [{ time: { count: 4, unit: 4 } }] }, parts: [] };

it("opens chord entry on an empty beat without re-rendering forever", async () => {
  render(
    <TooltipPrimitives.Provider>
      <Harness initial={score} />
    </TooltipPrimitives.Provider>,
  );
  fireEvent.click(screen.getByRole("button", { name: "Bar 1, quarter beat 2, add chord" }));
  const before = renders;
  await settle();
  expect(renders - before).toBeLessThan(5);
  const field = screen.getByRole("textbox", { name: "Chord · Bar 1 · Concert pitch" });
  fireEvent.change(field, { target: { value: "Am7" } });
  fireEvent.keyDown(field, { key: "Enter" });
  await settle();
  expect(screen.getByRole("button", { name: "Chord Am7, bar 1, concert pitch" })).toBeTruthy();
});

it("opens an existing chord for editing and drags it to another beat", async () => {
  const withChord = editChordTrackText(score, { measureIndex: 0, beat: 0, x: 0 }, "C");
  render(
    <TooltipPrimitives.Provider>
      <Harness initial={withChord} />
    </TooltipPrimitives.Provider>,
  );
  const chord = screen.getByRole("button", { name: "Chord C, bar 1, concert pitch" });
  fireEvent.doubleClick(chord);
  const before = renders;
  await settle();
  expect(renders - before).toBeLessThan(5);
  fireEvent.keyDown(screen.getByRole("textbox", { name: "Chord · Bar 1 · Concert pitch" }), { key: "Escape" });
  await settle();
  expect(screen.queryByRole("textbox", { name: "Chord · Bar 1 · Concert pitch" })).toBeNull();

  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue(new DOMRect(0, 0, 500, 300));
  fireEvent(screen.getByRole("button", { name: "Chord C, bar 1, concert pitch" }), pointer("pointerdown", 130, 40));
  fireEvent(window, pointer("pointermove", 195, 40));
  fireEvent(window, pointer("pointerup", 195, 40));
  await settle();
  expect(screen.getByRole("button", { name: "Bar 1, quarter beat 2, C" })).toBeTruthy();
  expect(screen.getByRole("button", { name: "Bar 1, quarter beat 1, add chord" })).toBeTruthy();
});

function pointer(type: string, x: number, y: number) {
  const event = new MouseEvent(type, {
    bubbles: true,
    cancelable: true,
    clientX: x,
    clientY: y,
    button: 0,
    buttons: 1,
  });
  Object.defineProperty(event, "pointerId", { value: 1 });
  return event;
}
