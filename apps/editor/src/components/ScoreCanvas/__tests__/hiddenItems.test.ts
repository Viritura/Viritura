import { describe, expect, it } from "vitest";
import type { DisplayList } from "@viritura/renderer";
import type { Score } from "@viritura/core";
import {
  HIDDEN_ITEM_COLOR,
  projectHiddenItemsForWrite,
  scoreHasHiddenItems,
  tintHiddenItems,
} from "../../../score/hiddenItems";

describe("hidden item Write-mode projection", () => {
  it("projects spaces to selectable rests without changing the source JSON", () => {
    const source = JSON.stringify({
      parts: [{ measures: [{ sequences: [{ content: [{ type: "space", duration: [1, 4] }] }] }] }],
    });

    expect(JSON.parse(projectHiddenItemsForWrite(source))).toEqual({
      parts: [
        {
          measures: [
            {
              sequences: [
                {
                  content: [
                    {
                      id: "__viritura_hidden_space_t0",
                      duration: { base: "quarter" },
                      rest: {},
                    },
                  ],
                },
              ],
            },
          ],
        },
      ],
    });
    expect(JSON.parse(source).parts[0].measures[0].sequences[0].content[0].type).toBe("space");
  });

  it("projects nested-tuplet spaces and incremental measure patches", () => {
    const patch = JSON.stringify({
      partMeasures: {
        0: {
          0: {
            sequences: [
              {
                content: [
                  {
                    type: "tuplet",
                    content: [{ type: "tuplet", content: [{ type: "space", duration: [1, 8] }] }],
                  },
                ],
              },
            ],
          },
        },
      },
    });

    const projected = JSON.parse(projectHiddenItemsForWrite(patch));
    expect(projected.partMeasures[0][0].sequences[0].content[0].content[0].content[0]).toEqual({
      id: "__viritura_hidden_space_t0_i0_i0",
      duration: { base: "eighth" },
      rest: {},
    });
  });

  it("tints only commands belonging to hidden-rest placeholders", () => {
    const displayList: DisplayList = {
      width: 100,
      height: 100,
      commands: [
        { type: "DrawGlyph", x: 10, y: 20, codepoint: 0xe4e5, font: "Bravura", size: 40, color: "#000000" },
        { type: "DrawGlyph", x: 30, y: 20, codepoint: 0xe4e5, font: "Bravura", size: 40, color: "#000000" },
      ],
      elementIds: ["p0/m0/s0/__viritura_hidden_space_t0", "p0/m0/s0/visible"],
    };

    const tinted = tintHiddenItems(displayList, null);
    expect(tinted.commands[0]).toMatchObject({ color: HIDDEN_ITEM_COLOR });
    expect(tinted.commands[1]).toMatchObject({ color: "#000000" });
  });

  it("reveals hidden harmony in full documents and global patches without changing authored flags or indices", () => {
    const chords = [
      { position: { fraction: [0, 1] }, root: { step: "C" }, hide: true },
      { position: { fraction: [1, 4] }, root: { step: "D" }, hide: false },
      { position: { fraction: [1, 2] }, root: { step: "E" } },
    ];
    const measure = { _x: { viritura: { chordSymbols: chords } } };
    for (const source of [{ global: { measures: [measure] }, parts: [] }, { globalMeasures: { 2: measure } }]) {
      const json = JSON.stringify(source);
      const projected = JSON.parse(projectHiddenItemsForWrite(json));
      const result = projected.global?.measures[0] ?? projected.globalMeasures[2];
      expect(result._x.viritura.chordSymbols).toEqual([{ ...chords[0], hide: false }, chords[1], chords[2]]);
      expect(JSON.stringify(source)).toBe(json);
    }
  });

  it("tints hidden chord copies and their diagrams while preserving hit targets and visible commands", () => {
    const score: Score = {
      global: { measures: [{ chordSymbols: [{ position: { fraction: [0, 1] }, root: { step: "C" }, hide: true }] }] },
      parts: [],
    };
    const displayList: DisplayList = {
      width: 100,
      height: 100,
      commands: [
        { type: "DrawText", x: 0, y: 0, text: "C", font: "serif", size: 12, color: "#000000" },
        { type: "DrawLine", x1: 0, y1: 0, x2: 10, y2: 0, width: 1, color: "#000000" },
        { type: "DrawText", x: 30, y: 0, text: "D", font: "serif", size: 12, color: "#000000" },
      ],
      elementIds: ["m0/chord0/p1/staff0", "m0/chord0/p1/staff0", "m0/chord1"],
      elementBboxes: [],
    };
    expect(scoreHasHiddenItems(score)).toBe(true);
    const tinted = tintHiddenItems(displayList, score);
    expect(tinted.commands.map((command) => "color" in command && command.color)).toEqual([
      HIDDEN_ITEM_COLOR,
      HIDDEN_ITEM_COLOR,
      "#000000",
    ]);
    expect(tinted.elementIds).toBe(displayList.elementIds);
    expect(tinted.elementBboxes).toBe(displayList.elementBboxes);
    expect(displayList.commands[0]).toMatchObject({ color: "#000000" });
    expect(score.global.measures[0]!.chordSymbols![0]!.hide).toBe(true);
  });

  it("tints retained Horizon layers and recolors deferred flattened commands after finalization", () => {
    const layer: DisplayList = {
      width: 100,
      height: 100,
      commands: [{ type: "DrawGlyph", x: 10, y: 20, codepoint: 0xe4e5, font: "Bravura", size: 40, color: "#000000" }],
      elementIds: ["p0/m0/s0/__viritura_hidden_space_t0"],
    };
    const displayList: DisplayList = { commands: [], width: 100, height: 100 };
    Object.defineProperty(displayList, "retainedRenderLayers", {
      value: [{ displayList: layer, bounds: null, stateCommands: [] }],
    });
    Object.defineProperty(displayList, "finalizeRetainedFrame", {
      value: () => {
        displayList.commands = layer.commands;
        displayList.elementIds = layer.elementIds;
      },
    });
    const tinted = tintHiddenItems(displayList, null);
    expect(tinted.retainedRenderLayers![0]!.displayList.commands[0]).toMatchObject({ color: HIDDEN_ITEM_COLOR });
    tinted.finalizeRetainedFrame!();
    expect(tinted.commands[0]).toMatchObject({ color: HIDDEN_ITEM_COLOR });
    expect(layer.commands[0]).toMatchObject({ color: "#000000" });
  });
});
