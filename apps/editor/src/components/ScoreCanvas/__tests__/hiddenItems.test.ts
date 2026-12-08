import { describe, expect, it } from "vitest";
import type { DisplayList } from "@viritura/renderer";
import type { Score } from "@viritura/core";
import {
  colorDisplayListElements,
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

  it("recolors only changed retained layers into the flattened list and reuses cached layer tints", () => {
    const glyph = (x: number) =>
      ({ type: "DrawGlyph", x, y: 20, codepoint: 0xe4e5, font: "Bravura", size: 40, color: "#000000" }) as const;
    const hidden: DisplayList = {
      width: 100,
      height: 100,
      commands: [glyph(10), glyph(20)],
      elementIds: ["p0/m0/s0/__viritura_hidden_space_t0", "p0/m0/s0/e0"],
    };
    const visible: DisplayList = { width: 100, height: 100, commands: [glyph(30)], elementIds: ["p0/m1/s0/e0"] };
    const frame = (layers: DisplayList[]): DisplayList => {
      const displayList: DisplayList = {
        width: 100,
        height: 100,
        commands: layers.flatMap((layer) => layer.commands),
        elementIds: layers.flatMap((layer) => layer.elementIds!),
      };
      Object.defineProperty(displayList, "retainedRenderLayers", {
        value: layers.map((layer) => ({ displayList: layer, bounds: null, stateCommands: [] })),
      });
      return displayList;
    };
    const first = tintHiddenItems(frame([hidden, visible]), null);
    expect(first.commands.map((command) => "color" in command && command.color)).toEqual([
      HIDDEN_ITEM_COLOR,
      "#000000",
      "#000000",
    ]);
    expect(first.commands[2]).toBe(visible.commands[0]);
    const edited: DisplayList = { ...visible, commands: [glyph(40)] };
    const second = tintHiddenItems(frame([hidden, edited]), null);
    expect(second.retainedRenderLayers![0]!.displayList.commands).toBe(
      first.retainedRenderLayers![0]!.displayList.commands,
    );
    expect(second.commands[0]).toBe(first.commands[0]);
    expect(second.commands[2]).toBe(edited.commands[0]);
  });

  it("keeps unchanged layers across a color transition and reuses plans for translated copies", () => {
    const glyph = (x: number) =>
      ({ type: "DrawGlyph", x, y: 20, codepoint: 0xe0a4, font: "Bravura", size: 40, color: "#000000" }) as const;
    const m0: DisplayList = { width: 100, height: 100, commands: [glyph(10)], elementIds: ["p0/m0/e0"] };
    const m1: DisplayList = { width: 100, height: 100, commands: [glyph(30)], elementIds: ["p0/m1/e0"] };
    const frame = (layers: DisplayList[]): DisplayList => {
      const displayList: DisplayList = {
        width: 100,
        height: 100,
        commands: layers.flatMap((layer) => layer.commands),
        elementIds: layers.flatMap((layer) => layer.elementIds!),
      };
      Object.defineProperty(displayList, "retainedRenderLayers", {
        value: layers.map((layer) => ({ displayList: layer, bounds: null, stateCommands: [] })),
      });
      return displayList;
    };
    const firstColors = new Map([
      ["p0/m0/e0", "#ff0000"],
      ["p0/m1/e0", "#ff0000"],
    ]);
    const firstColor = (_command: unknown, id: string) => firstColors.get(id);
    const first = colorDisplayListElements(frame([m0, m1]), firstColor);

    const secondColors = new Map([["p0/m0/e0", "#ff0000"]]);
    let calls = 0;
    const secondColor = (_command: unknown, id: string) => {
      calls++;
      return secondColors.get(id);
    };
    const translated: DisplayList = { ...m0, commands: [{ ...glyph(10), x: 60 }] };
    const second = colorDisplayListElements(frame([m0, m1, translated]), secondColor, {
      from: firstColor,
      changedIds: new Set(["p0/m1/e0"]),
    });
    const layers = second.retainedRenderLayers!.map((layer) => layer.displayList.commands);
    expect(layers[0]).toBe(first.retainedRenderLayers![0]!.displayList.commands);
    expect(layers[1]).toBe(m1.commands);
    expect(layers[2]![0]).toMatchObject({ x: 60, color: "#ff0000" });
    expect(second.commands.map((command) => "color" in command && command.color)).toEqual([
      "#ff0000",
      "#000000",
      "#ff0000",
    ]);
    expect(calls).toBe(1);
  });
});
