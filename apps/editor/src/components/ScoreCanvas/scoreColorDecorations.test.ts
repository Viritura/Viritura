import { describe, expect, it } from "vitest";
import type { Pitch, Score } from "@viritura/core";
import type { DisplayList, DrawGlyph, RenderCommand } from "@viritura/renderer";
import { HIDDEN_ITEM_COLOR } from "../../score/hiddenItems";
import { noteRangeElementColor, OUT_OF_RANGE_NOTE_COLOR } from "./instrumentNoteRangeHighlights";
import { decorateScoreColors } from "./scoreColorDecorations";

const LOW: Pitch = { step: "C", octave: 3 };
const MIDDLE: Pitch = { step: "C", octave: 4 };

function flute(measurePitches: Pitch[], eventId = "e"): Score {
  return {
    mnx: { version: 1 },
    global: { measures: measurePitches.map(() => ({ time: { count: 4, unit: 4 } })) },
    parts: [
      {
        id: "flute",
        name: "Flute",
        _x: { viritura: { instrumentId: "wind.flutes.flute" } },
        measures: measurePitches.map((pitch) => ({
          sequences: [{ content: [{ type: "event", id: eventId, duration: { base: "whole" }, notes: [{ pitch }] }] }],
        })),
      },
    ],
  };
}

function glyph(codepoint: number): DrawGlyph {
  return { type: "DrawGlyph", x: 0, y: 0, codepoint, font: "Bravura", size: 12, color: "#000000" };
}

/** One retained system per measure: a notehead plus a hidden-rest placeholder. */
function system(measure: number, eventId = "e"): DisplayList {
  return {
    commands: [glyph(0xe0a4), glyph(0xe4e5)],
    elementIds: [`p0/m${measure}/s0/${eventId}/n0`, `p0/m${measure}/s1/__viritura_hidden_space_t0`],
    width: 100,
    height: 100,
  };
}

function frame(systems: DisplayList[]): DisplayList {
  return {
    commands: systems.flatMap((list) => list.commands),
    elementIds: systems.flatMap((list) => list.elementIds!),
    width: 100,
    height: 100,
    retainedRenderLayers: systems.map((displayList) => ({ displayList, bounds: null, stateCommands: [] })),
  };
}

const colors = (commands: readonly RenderCommand[]) =>
  commands.map((command) => ("color" in command ? command.color : null));
const layerCommands = (list: DisplayList, index: number) => list.retainedRenderLayers![index]!.displayList.commands;

describe("score color decorations", () => {
  it("applies range warnings and the hidden tint together, keeping warnings when the tint is off", () => {
    const systems = [system(0)];
    const score = flute([LOW]);

    expect(colors(decorateScoreColors(frame(systems), score, true).commands)).toEqual([
      OUT_OF_RANGE_NOTE_COLOR,
      HIDDEN_ITEM_COLOR,
    ]);
    expect(colors(decorateScoreColors(frame(systems), score, false).commands)).toEqual([
      OUT_OF_RANGE_NOTE_COLOR,
      "#000000",
    ]);
  });

  it("gives range warnings precedence over the hidden tint on the same element", () => {
    const eventId = "__viritura_hidden_space_t1";
    const decorated = decorateScoreColors(frame([system(0, eventId)]), flute([LOW], eventId), true);
    expect(decorated.commands[0]).toMatchObject({ color: OUT_OF_RANGE_NOTE_COLOR });
  });

  it("recolors only systems whose warning colors changed", () => {
    const systems = [system(0), system(1)];
    const first = decorateScoreColors(frame(systems), flute([LOW, MIDDLE]), true);
    const edited = decorateScoreColors(frame(systems), flute([LOW, LOW]), true);

    expect(layerCommands(edited, 0)).toBe(layerCommands(first, 0));
    expect(layerCommands(edited, 1)).not.toBe(layerCommands(first, 1));
    expect(colors(edited.commands)).toEqual([
      OUT_OF_RANGE_NOTE_COLOR,
      HIDDEN_ITEM_COLOR,
      OUT_OF_RANGE_NOTE_COLOR,
      HIDDEN_ITEM_COLOR,
    ]);
    expect(colors(layerCommands(first, 1))).toEqual(["#000000", HIDDEN_ITEM_COLOR]);
  });

  it("reports only the edited measure's notes as changed", () => {
    noteRangeElementColor(flute([LOW, MIDDLE, LOW]));
    const edited = noteRangeElementColor(flute([LOW, LOW, MIDDLE]));
    expect([...edited!.transition!.changedIds].sort()).toEqual(["p0/m1/s0/e/n0", "p0/m2/s0/e/n0"]);
    expect(noteRangeElementColor(flute([LOW, LOW, MIDDLE]))!.color).toBe(edited!.color);
  });
});
