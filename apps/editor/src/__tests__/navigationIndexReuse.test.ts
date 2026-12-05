import { describe, expect, it, vi } from "vitest";
import { produce } from "immer";
import type { NoteEvent, Score } from "@viritura/core";
import { buildNavigationIndex, reuseNavigationIndex } from "../navigation/NavigationIndex";
import { handleArrowLeftRight } from "../keyboard/navigationHandlers";
import type { KeyboardHandlerContext } from "../keyboard/types";

function note(id: string, step: "C" | "D" | "E" = "C"): NoteEvent {
  return { type: "event", id, duration: { base: "quarter" }, notes: [{ pitch: { step, octave: 4 } }] };
}

function makeScore(): Score {
  const part = (id: string) => ({
    id,
    name: id,
    measures: [0, 1].map((m) => ({
      sequences: [{ content: [note(`${id}m${m}a`), note(`${id}m${m}b`, "D")] }],
    })),
  });
  return {
    mnx: { version: 1 },
    global: { measures: [{ time: { count: 4, unit: 4 } }, {}] },
    parts: [part("a"), part("b")],
  };
}

function firstEvent(score: Score, p: number, m: number, e: number): NoteEvent {
  return score.parts[p]!.measures[m]!.sequences[0]!.content[e] as NoteEvent;
}

describe("reuseNavigationIndex", () => {
  it("keeps the previous index for pitch and articulation edits", () => {
    const before = makeScore();
    const index = buildNavigationIndex(before);
    const pitched = produce(before, (draft) => {
      firstEvent(draft, 1, 1, 0).notes[0]!.pitch = { step: "E", octave: 5, alter: 1 };
    });
    const articulated = produce(pitched, (draft) => {
      firstEvent(draft, 0, 0, 1).markings = { accent: {} };
    });

    expect(reuseNavigationIndex(before, index, pitched)).toBe(index);
    expect(reuseNavigationIndex(pitched, index, articulated)).toBe(index);
    expect(index).toEqual(buildNavigationIndex(articulated));
  });

  it.each<[string, (draft: Score) => void]>([
    ["insert", (d) => void d.parts[0]!.measures[1]!.sequences[0]!.content.splice(1, 0, note("new"))],
    ["delete", (d) => void d.parts[1]!.measures[0]!.sequences[0]!.content.splice(0, 1)],
    ["duration", (d) => void (firstEvent(d, 0, 1, 0).duration = { base: "half" })],
    ["last-event duration", (d) => void (firstEvent(d, 1, 0, 1).duration = { base: "eighth" })],
    [
      "tuplet wrap",
      (d) => {
        const content = d.parts[0]!.measures[0]!.sequences[0]!.content;
        content.splice(1, 1, {
          type: "tuplet",
          inner: { multiple: 3, duration: { base: "eighth" } },
          outer: { multiple: 1, duration: { base: "quarter" } },
          content: [content[1]!],
        });
      },
    ],
    ["measure append", (d) => void d.parts[0]!.measures.push({ sequences: [{ content: [] }] })],
    ["part removal", (d) => void d.parts.pop()],
    ["key signature", (d) => void (d.global.measures[1]!.key = { fifths: 2 })],
    [
      "chord symbol",
      (d) => void (d.global.measures[1]!.chordSymbols = [{ position: { fraction: [0, 1] }, root: { step: "C" } }]),
    ],
  ])("rebuilds after a structural %s edit", (_name, edit) => {
    const before = makeScore();
    const after = produce(before, edit);

    expect(reuseNavigationIndex(before, buildNavigationIndex(before), after)).toBeNull();
  });

  it("navigates to the following event after a pitch edit", () => {
    const before = makeScore();
    const index = buildNavigationIndex(before);
    const after = produce(before, (draft) => {
      firstEvent(draft, 0, 0, 0).notes[0]!.pitch = { step: "E", octave: 4 };
    });
    const selectElement = vi.fn();
    const ids = index.entries.filter((e) => e.partIndex === 0 && e.measureIndex === 0 && e.elementType === "event");
    const ctx = {
      getNavIndex: () => reuseNavigationIndex(before, index, after),
      getSelection: () => ({ kind: "single", elementId: ids[0]!.elementId }),
      selectElement,
    } as unknown as KeyboardHandlerContext;

    handleArrowLeftRight(new KeyboardEvent("keydown", { key: "ArrowRight" }), false, ctx);

    expect(selectElement).toHaveBeenCalledWith(ids[1]!.elementId);
    expect(ids[1]!.elementId).toBe(buildNavigationIndex(after).entries.find((e) => e.eventIndex === 1)!.elementId);
  });
});
