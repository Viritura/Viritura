/**
 * Round-trip tests for all MNX example files.
 *
 * For each .mnx file: parse → serialize → parse again. The two parsed
 * Score objects must be deeply equal. This ensures no data is lost
 * during the parse/serialize cycle.
 */

import { describe, it, expect } from "vitest";
import { compareStaffChangePositions, layoutSourcesAtPosition, setKeySignature } from "@viritura/core";
import { parseMnx, parseMnxWithDiagnostics } from "../mnx/parser";
import { serializeMnx } from "../mnx/serializer";
import { validateRawScore } from "../mnx/validator";
import * as fs from "node:fs";
import { mnxFixtures } from "./mnxCorpus";

describe("MNX round-trip (parse → serialize → parse)", () => {
  it("preserves authored part labels as explicit overrides without inventing house-style defaults", () => {
    const source = {
      mnx: { version: 1 },
      global: { measures: [{ id: "m1" }] },
      parts: ["cello", "flute"].map((id) => ({ id, name: id, measures: [{ sequences: [] }] })),
      layouts: [
        { id: "cello", content: [{ type: "staff", labelRef: { ref: "auto" }, sources: [{ part: "cello" }] }] },
        { id: "flute", content: [{ type: "staff", sources: [{ part: "flute" }] }] },
      ],
      scores: [
        { name: "Violoncellos", layout: "cello" },
        { name: "Flute", layout: "flute" },
      ],
    };
    const parsed = parseMnx(source);
    expect(parsed.scores![0]!.instrumentNameDisplay).toEqual({ firstSystem: "full", subsequentSystems: "short" });
    expect(parsed.scores![1]!.instrumentNameDisplay).toBeUndefined();
    expect(parsed.instrumentNameDisplayDefaults).toBeUndefined();
    const saved = serializeMnx(parsed);
    expect(saved.layouts).toEqual(source.layouts);
    expect(saved.scores![0]!._x?.["viritura"]).toMatchObject({
      instrumentNameDisplay: { firstSystem: "full", subsequentSystems: "short" },
    });
    expect(parseMnx(saved)).toEqual(parsed);

    const withHouseStyle = parseMnx({
      ...source,
      _x: {
        viritura: { instrumentNameDisplayDefaults: { part: { firstSystem: "hidden", subsequentSystems: "hidden" } } },
      },
    });
    expect(withHouseStyle.scores![0]!.instrumentNameDisplay).toBeUndefined();
  });

  it("round-trips independent, adjacent staff changes and restores default sources at the next system", () => {
    const loc = (measure: string, fraction: [number, number], graceIndex?: number) => ({
      measure,
      position: { fraction, ...(graceIndex === undefined ? {} : { graceIndex }) },
    });
    const changes = [
      {
        id: "change-a",
        staff: "upper",
        start: loc("m0", [1, 4], 2),
        end: loc("m0", [3, 4]),
        sources: [{ part: "b", stem: "up" }],
      },
      { staff: "upper", start: loc("m0", [3, 4]), end: loc("m1", [1, 2]), sources: [{ part: "c" }] },
      { staff: "lower", start: loc("m0", [1, 2]), sources: [{ part: "a" }] },
    ];
    const input = {
      mnx: { version: 1 },
      global: { measures: [{ id: "m0", time: { count: 4, unit: 4 } }, { id: "m1" }, { id: "m2" }] },
      parts: ["a", "b", "c"].map((id) => ({
        id,
        measures: [{ sequences: [] }, { sequences: [] }, { sequences: [] }],
      })),
      layouts: [
        {
          id: "layout",
          content: [
            { type: "staff", id: "upper", _c: "upper staff", sources: [{ part: "a" }] },
            { type: "staff", id: "lower", sources: [{ part: "b" }] },
          ],
        },
      ],
      scores: [
        {
          name: "Score",
          pages: [{ layout: "layout", systems: [{ measure: "m0", staffChanges: changes }, { measure: "m2" }] }],
        },
      ],
    };
    const score = parseMnx(input);
    const saved = serializeMnx(score);
    expect(saved.layouts?.[0]?.content).toMatchObject(input.layouts[0]!.content);
    expect(saved.scores?.[0]?.pages?.[0]?.layout).toBe("layout");
    expect(saved.scores?.[0]?.pages?.[0]?.systems?.[0]?.staffChanges).toEqual(changes);
    expect(parseMnx(saved)).toEqual(score);
    const parts = (measure: number, fraction: [number, number], graceIndex?: number) =>
      layoutSourcesAtPosition(score, 0, measure, { fraction, ...(graceIndex === undefined ? {} : { graceIndex }) }).map(
        (sources) => sources.map((source) => source.part),
      );
    expect(parts(0, [1, 4], 3)).toEqual([["a"], ["b"]]);
    expect(parts(0, [1, 4], 2)).toEqual([["b"], ["b"]]);
    expect(parts(0, [1, 2], 0)).toEqual([["b"], ["a"]]);
    expect(parts(0, [3, 4])).toEqual([["c"], ["a"]]);
    expect(parts(1, [1, 2])).toEqual([["a"], ["a"]]);
    expect(parts(2, [0, 1])).toEqual([["a"], ["b"]]);
  });

  it("orders staff-change fractions exactly and places grace indices before the principal event", () => {
    expect(compareStaffChangePositions({ fraction: [9007199254740991, 9007199254740990] }, { fraction: [1, 1] })).toBe(
      1,
    );
    expect(compareStaffChangePositions({ fraction: [1, 2] }, { fraction: [2, 4], graceIndex: 2 })).toBe(-1);
    expect(compareStaffChangePositions({ fraction: [1, 2], graceIndex: 2 }, { fraction: [1, 2], graceIndex: 0 })).toBe(
      -1,
    );
    expect(() => compareStaffChangePositions({ fraction: [1, 0] }, { fraction: [0, 1] })).toThrow(RangeError);
  });

  it("uses system, page, then score layouts without carrying overrides forward", () => {
    const change = (staff: string, part: string) => ({
      staff,
      start: { measure: staff === "page" ? "m1" : "m2", position: { fraction: [0, 1] } },
      sources: [{ part }],
    });
    const input = {
      mnx: { version: 1 },
      global: { measures: ["m0", "m1", "m2", "m3"].map((id) => ({ id })) },
      parts: ["a", "b", "c"].map((id) => ({
        id,
        measures: Array.from({ length: 4 }, () => ({ sequences: [] })),
      })),
      layouts: [
        { id: "score", content: [{ type: "staff", id: "base", sources: [{ part: "a" }] }] },
        { id: "page", content: [{ type: "staff", id: "page", sources: [{ part: "b" }] }] },
        { id: "system", content: [{ type: "staff", id: "system", sources: [{ part: "c" }] }] },
      ],
      scores: [
        {
          name: "Score",
          layout: "score",
          pages: [
            {
              layout: "page",
              systems: [
                { measure: "m0", layout: "system" },
                { measure: "m1", staffChanges: [change("page", "c")] },
              ],
            },
            { systems: [{ measure: "m2", staffChanges: [change("base", "b")] }, { measure: "m3" }] },
          ],
        },
      ],
    };
    const score = parseMnx(input);
    expect([0, 1, 2, 3].map((measure) => layoutSourcesAtPosition(score, 0, measure)[0]?.[0]?.part)).toEqual([
      "c",
      "c",
      "b",
      "a",
    ]);
    expect(parseMnx(serializeMnx(score))).toEqual(score);
  });

  it("preserves bar-number defaults and partial layout overrides, including false values", () => {
    const source = {
      mnx: { version: 1 },
      global: { measures: [{ id: "m0", time: { count: 4, unit: 4 } }] },
      parts: [{ id: "p", measures: [{ sequences: [] }] }],
      layouts: [{ id: "L", content: [{ type: "staff", sources: [{ part: "p" }] }] }],
      scores: [
        { name: "Score", layout: "L" },
        {
          name: "Part",
          layout: "L",
          _x: {
            viritura: {
              barNumbers: {
                frequency: "everyBar",
                showFirst: false,
                italic: false,
                enclosure: "circle",
                onStaff: false,
                showStaffLine: false,
                placements: [],
                aboveGroups: [["p"]],
                distance: 0,
              },
              autoHideEmptyParts: ["p"],
              autoHideEmptyStaves: { firstSystem: "show", keepVisible: [{ measure: "m0", parts: ["p"] }] },
            },
          },
        },
      ],
      _x: {
        viritura: {
          barNumbers: {
            placement: "aboveSystem",
            placements: ["aboveSystem", "belowSystem"],
            family: "sans-serif",
            size: 1.5,
            bold: true,
            showFirst: true,
            horizontalAlignment: "center",
            distance: 3.25,
            onStaff: true,
          },
        },
      },
    };
    const score = parseMnx(source);
    const saved = serializeMnx(score);
    expect(saved._x?.["viritura"]).toMatchObject(source._x.viritura);
    expect(saved.scores?.[1]?._x?.["viritura"]).toEqual({
      ...source.scores[1]!._x!.viritura,
      instrumentNameDisplay: { firstSystem: "hidden", subsequentSystems: "hidden" },
    });
    expect(parseMnx(saved)).toEqual(score);
    expect(score.scores?.[0]?.barNumbers).toBeUndefined();
  });

  it.each([
    { size: 0 },
    { size: 9 },
    { frequency: "sometimes" },
    { placement: "betweenStaves" },
    { bold: "yes" },
    { distance: -0.25 },
    { distance: "3" },
    { onStaff: "yes" },
    { horizontalAlignment: "inset" },
    { placements: ["aboveSystem", "aboveSystem"] },
    { placements: ["betweenStaves"] },
    { aboveGroups: [[]] },
    { aboveGroups: [["p"], ["p"]] },
    { aboveGroups: [["p", "p"]] },
    { showStaffLine: "yes" },
  ])("rejects invalid bar-number settings %j", (barNumbers) => {
    expect(() =>
      parseMnx({
        mnx: { version: 1 },
        global: { measures: [] },
        parts: [],
        _x: { viritura: { barNumbers } },
      }),
    ).toThrow();
  });

  it("preserves the automatically added barline when a key change is saved", () => {
    const score = parseMnx({
      mnx: { version: 1 },
      global: { measures: [{ key: { fifths: 0 } }, {}] },
      parts: [{ measures: [{ sequences: [] }, { sequences: [] }] }],
    });
    const edited = setKeySignature(score, 1, { fifths: -2 });

    const saved = serializeMnx(edited);

    expect(saved.global.measures[0]!.barline).toEqual({ type: "double" });
    expect(parseMnx(saved).global.measures[0]!.barline).toEqual({ type: "double" });
  });

  it("omits a redundant explicit directionHint of auto", () => {
    // `auto` is the documented default (w3c-cg/mnx#553), so serializing it
    // would only add noise.
    const source = {
      mnx: { version: 1 },
      global: { measures: [{ time: { count: 4, unit: 4 } }] },
      parts: [
        {
          measures: [
            {
              sequences: [
                {
                  directionHint: "auto",
                  content: [{ duration: { base: "whole" }, rest: {} }],
                },
              ],
            },
          ],
        },
      ],
    };

    const serialized = serializeMnx(parseMnx(source));
    expect(serialized.parts[0]!.measures[0]!.sequences[0]).not.toHaveProperty("directionHint");
  });

  it("preserves upper and lower direction hints", () => {
    const source = {
      mnx: { version: 1 },
      global: { measures: [{ time: { count: 4, unit: 4 } }] },
      parts: [
        {
          measures: [
            {
              sequences: [
                { directionHint: "lower", content: [{ duration: { base: "whole" }, rest: {} }] },
                { directionHint: "upper", content: [{ duration: { base: "whole" }, rest: {} }] },
              ],
            },
          ],
        },
      ],
    };

    const serialized = serializeMnx(parseMnx(source));
    expect(serialized.parts[0]!.measures[0]!.sequences.map((s) => s["directionHint"])).toEqual(["lower", "upper"]);
  });

  it("preserves an explicit dotted rest", () => {
    const source = {
      mnx: { version: 1 },
      global: { measures: [{ time: { count: 3, unit: 4 } }] },
      parts: [
        {
          measures: [
            {
              sequences: [
                {
                  content: [{ duration: { base: "half", dots: 1 }, rest: {} }],
                },
              ],
            },
          ],
        },
      ],
    };

    const parsed = parseMnx(source);
    const serialized = serializeMnx(parsed);
    expect(serialized.parts[0]!.measures[0]!.sequences[0]!.content).toMatchObject(
      source.parts[0]!.measures[0]!.sequences[0]!.content,
    );
    expect(parseMnx(serialized)).toEqual(parsed);
  });

  it("preserves recursive beams and beamlet directions", () => {
    const source = {
      mnx: { version: 1 },
      global: { measures: [{}] },
      parts: [
        {
          measures: [
            {
              beams: [
                {
                  events: ["e1", "e2", "e3"],
                  beams: [
                    {
                      events: ["e1", "e2"],
                      beams: [{ events: ["e2"], direction: "left" }],
                    },
                    { events: ["e3"], direction: "right" },
                  ],
                },
              ],
              sequences: [{ content: [] }],
            },
          ],
        },
      ],
    };

    expect(serializeMnx(parseMnx(source)).parts[0]!.measures[0]!.beams).toEqual(source.parts[0]!.measures[0]!.beams);
  });

  it("preserves linked cross-barline tuplet fragments", () => {
    const fragment = (type: "start" | "stop") => ({
      type: "tuplet",
      inner: { duration: { base: "eighth" }, multiple: 3 },
      outer: { duration: { base: "eighth" }, multiple: 2 },
      content: [{ id: `${type}-event`, duration: { base: "eighth" }, rest: {} }],
      _x: { viritura: { span: { id: "cross-bar-triplet", type } } },
    });
    const source = {
      mnx: { version: 1 },
      global: { measures: [{}, {}] },
      parts: [
        {
          measures: [
            { sequences: [{ content: [fragment("start")] }] },
            { sequences: [{ content: [fragment("stop")] }] },
          ],
        },
      ],
    };

    const parsed = parseMnx(source);
    expect(parsed.parts[0]!.measures[0]!.sequences[0]!.content[0]).toMatchObject({
      span: { id: "cross-bar-triplet", type: "start" },
    });
    expect(serializeMnx(parsed).parts[0]!.measures).toEqual(source.parts[0]!.measures);
  });

  it("preserves a full-measure rest's ID, fermata and local caesura without creating events", () => {
    const source = {
      mnx: { version: 1 },
      global: { measures: [{ time: { count: 5, unit: 2 } }] },
      parts: [
        {
          measures: [
            {
              sequences: [
                {
                  content: [],
                  fullMeasure: {
                    id: "rest1",
                    fermata: { symbol: "square" },
                    _x: { viritura: { caesura: { shape: "short", marks: 1 } } },
                  },
                },
              ],
            },
          ],
        },
      ],
    };

    const parsed = parseMnx(source);
    expect(parsed.parts[0]!.measures[0]!.sequences[0]).toMatchObject({
      content: [],
      fullMeasure: {
        id: "rest1",
        visualDuration: { base: "whole" },
        fermata: { symbol: "square" },
        caesura: { style: "short", marks: 1 },
      },
    });
    expect(serializeMnx(parsed).parts[0]!.measures[0]!.sequences![0]!.fullMeasure).toMatchObject({
      id: "rest1",
      _x: { viritura: { caesura: { shape: "short", marks: 1 } } },
    });
    expect(parseMnx(serializeMnx(parsed))).toEqual(parsed);
  });

  it("preserves generated shared-staff label overrides", () => {
    const condensingLabels = [
      { slot: "entry", text: "unis." },
      { slot: "unison", hidden: true },
    ];
    const source = {
      mnx: { version: 1 },
      global: { measures: [{ time: { count: 4, unit: 4 } }] },
      parts: [{ measures: [{ sequences: [{ content: [] }], _x: { viritura: { condensingLabels } } }] }],
    };
    expect(validateRawScore(source).ok).toBe(true);
    expect(
      validateRawScore({
        ...source,
        parts: [
          { measures: [{ sequences: [{ content: [] }], _x: { viritura: { condensingLabels: [{ slot: "exit" }] } } }] },
        ],
      }).ok,
    ).toBe(false);

    const parsed = parseMnx(source);
    expect(parsed.parts[0]!.measures[0]!.condensingLabels).toEqual(condensingLabels);
    expect(serializeMnx(parsed).parts[0]!.measures[0]!._x).toEqual({ viritura: { condensingLabels } });
  });

  it("preserves the stemmed solo condensing override", () => {
    const viritura = { condensingOverride: "stemmedSolo" };
    const source = {
      mnx: { version: 1 },
      global: { measures: [{ time: { count: 3, unit: 4 } }] },
      parts: [{ measures: [{ sequences: [{ content: [] }], _x: { viritura } }] }],
    };

    expect(validateRawScore(source).ok).toBe(true);
    expect(serializeMnx(parseMnx(source)).parts[0]!.measures[0]!._x).toEqual({ viritura });
  });

  it("preserves all editable ottava properties", () => {
    const source = {
      mnx: { version: 1 },
      global: { measures: [{ id: "m1" }] },
      parts: [
        {
          staves: 2,
          measures: [
            {
              ottavas: [
                {
                  value: -3,
                  placement: "below",
                  staff: 2,
                  voice: "lower",
                  position: { fraction: [1, 4] },
                  end: { measure: "m1", position: { fraction: [3, 4] } },
                },
              ],
              sequences: [{ content: [] }],
            },
          ],
        },
      ],
    };

    const parsed = parseMnx(source);
    const serialized = serializeMnx(parsed);
    expect(serialized.parts[0]!.measures[0]!.ottavas).toEqual(source.parts[0]!.measures[0]!.ottavas);
    expect(parseMnx(serialized)).toEqual(parsed);
  });

  it("does not shift encoded pitches while parsing and serializing an ottava", () => {
    const source: ReturnType<typeof serializeMnx> = JSON.parse(
      fs.readFileSync(mnxFixtures.find((fixture) => fixture.name === "fixtures/ottavas-8va.mnx")!.path, "utf8"),
    );
    const parsed = parseMnx(source);
    const serialized = serializeMnx(parsed);
    expect(serialized.parts[0]!.measures[0]!.ottavas).toEqual(source.parts[0]!.measures[0]!.ottavas);
    const pitches = (score: typeof serialized) =>
      score.parts[0]!.measures.flatMap((measure) =>
        (measure.sequences ?? []).flatMap((sequence) =>
          sequence.content.flatMap((event) =>
            event.type === undefined ? (event.notes?.map((note) => note.pitch) ?? []) : [],
          ),
        ),
      );
    expect(pitches(serialized)).toEqual(pitches(source));
    expect(parseMnx(serialized)).toEqual(parsed);
  });

  it("preserves full, abbreviated, and hidden instrument-label policies", () => {
    const source = {
      mnx: { version: 1 },
      global: { measures: [] },
      parts: [
        { id: "fl", name: "Flute", shortName: "Fl.", measures: [] },
        { id: "ob", name: "Oboe", shortName: "Ob.", measures: [] },
        { id: "cl", name: "Clarinet", shortName: "Cl.", measures: [] },
      ],
      layouts: [
        {
          id: "score",
          content: [
            { type: "staff", labelRef: { ref: "auto" }, sources: [{ part: "fl" }] },
            { type: "staff", labelRef: { ref: "shortName" }, sources: [{ part: "ob" }] },
            { type: "staff", sources: [{ part: "cl" }] },
          ],
        },
      ],
    };

    expect(serializeMnx(parseMnx(source)).layouts).toEqual(source.layouts);
  });

  it("round-trips v57 group, staff, and source label references", () => {
    const source = {
      mnx: { version: 1 },
      global: { measures: [] },
      parts: [
        { id: "fl", name: "Flute", measures: [] },
        { id: "ob", name: "Oboe", measures: [] },
      ],
      layouts: [
        {
          id: "score",
          content: [
            {
              type: "group",
              labelRef: { target: "ob", _c: "Group", id: "group-label", _x: { example: { key: 1 } } },
              content: [
                {
                  type: "staff",
                  symbol: "square",
                  labelRef: { ref: "name", target: "ob" },
                  sources: [{ part: "fl", label: "", labelRef: { ref: "shortName", target: "fl" } }],
                },
              ],
            },
          ],
        },
      ],
    };
    expect(serializeMnx(parseMnx(source)).layouts).toEqual(source.layouts);
  });

  it.each(["notation", "tab", "both"] as const)("round-trips layout-staff tablature=%s", (tablature) => {
    const source = {
      mnx: { version: 1 },
      global: { measures: [] },
      parts: [{ id: "gtr", name: "Guitar", measures: [] }],
      layouts: [
        {
          id: "part",
          content: [
            { type: "staff", _x: { viritura: { tablature }, other: { kept: true } }, sources: [{ part: "gtr" }] },
          ],
        },
      ],
    };
    const score = parseMnx(source);
    expect(score.layouts![0]!.content[0]).toEqual({
      type: "staff",
      tablature,
      _x: { other: { kept: true } },
      sources: [{ part: "gtr" }],
    });
    expect(serializeMnx(score).layouts).toEqual(source.layouts);
  });

  it.each([true, false])("round-trips section group names with showGroupName=%s", (showGroupName) => {
    const source = {
      mnx: { version: 1 },
      global: { measures: [] },
      parts: [
        { id: "fl", name: "Flute", measures: [] },
        { id: "ob", name: "Oboe", measures: [] },
      ],
      layouts: [
        {
          id: "score",
          content: [
            {
              type: "group",
              label: "Woodwinds",
              _x: { viritura: { showGroupName } },
              content: [
                { type: "staff", sources: [{ part: "fl" }] },
                { type: "staff", sources: [{ part: "ob" }] },
              ],
            },
          ],
        },
      ],
    };
    const score = parseMnx(source);
    expect(score.layouts![0]!.content[0]).toMatchObject({ label: "Woodwinds", showGroupName });
    expect(serializeMnx(score).layouts).toEqual(source.layouts);
    const invalid = {
      ...source,
      layouts: [
        {
          id: "score",
          content: [{ ...source.layouts[0]!.content[0], _x: { viritura: { showGroupName: "true" } } }],
        },
      ],
    };
    expect(() => parseMnx(invalid)).toThrow();
  });

  it("preserves source-part chord-symbol visibility without layout switches", () => {
    const source = {
      mnx: { version: 1 },
      global: { measures: [] },
      parts: [
        { id: "keyboard.piano", name: "Piano", measures: [], _x: { viritura: { chordSymbolVisibility: "show" } } },
      ],
      layouts: [
        {
          id: "piano-part",
          content: [
            { type: "staff", sources: [{ part: "keyboard.piano", staff: 1 }] },
            {
              type: "staff",
              sources: [{ part: "keyboard.piano", staff: 2 }],
            },
          ],
        },
      ],
    };

    const parsed = parseMnx(source);
    const serialized = serializeMnx(parsed);
    expect(parsed.parts[0]?.chordSymbolVisibility).toBe("show");
    expect(serialized.parts).toEqual(source.parts);
    expect(serialized.layouts).toEqual(source.layouts);
  });

  it("preserves the per-part transposition-in-name policy", () => {
    const source = {
      mnx: { version: 1 },
      global: { measures: [] },
      parts: [
        {
          id: "tpt",
          name: "Trumpet",
          measures: [],
          _x: { viritura: { instrumentId: "brass.trumpet.c", transpositionInName: "hide" } },
        },
      ],
    };

    const parsed = parseMnx(source);
    expect(parsed.parts[0]?.transpositionInName).toBe("hide");
    expect(serializeMnx(parsed).parts).toEqual(source.parts);
    expect(() =>
      parseMnx({ ...source, parts: [{ ...source.parts[0]!, _x: { viritura: { transpositionInName: "never" } } }] }),
    ).toThrow();
  });

  it("preserves chord-symbol house style", () => {
    const source = {
      mnx: { version: 1 },
      global: { measures: [] },
      parts: [],
      _x: {
        viritura: {
          chordSymbolStyle: {
            rootCase: "lowercaseMinor",
            majorSeventh: "maj",
            minor: "none",
            diminished: "dim",
            halfDiminished: "minorFlatFive",
            augmented: "aug",
            extensions: "baseline",
          },
        },
      },
    };

    expect(serializeMnx(parseMnx(source))._x).toEqual(source._x);
  });

  it("preserves independent first and subsequent system label policies", () => {
    const source = {
      mnx: { version: 1 },
      global: { measures: [] },
      parts: [],
      layouts: [],
      scores: [
        {
          name: "Full Score",
          _x: {
            viritura: {
              instrumentNameDisplay: {
                firstSystem: "hidden",
                subsequentSystems: "full",
              },
            },
          },
        },
      ],
    };

    expect(serializeMnx(parseMnx(source)).scores).toEqual(source.scores);
  });

  it("preserves per-score empty-staff opt-ins without changing another view", () => {
    const source = {
      mnx: { version: 1 },
      global: { measures: [] },
      parts: [],
      layouts: [],
      scores: [
        { name: "Conductor", _x: { viritura: { autoHideEmptyParts: ["flute", "piano"] } } },
        { name: "Part", _x: { viritura: { autoHideEmptyParts: [] } } },
      ],
    };
    expect(serializeMnx(parseMnx(source)).scores).toEqual(source.scores);
    for (const invalid of [["piano", "piano"], [1], [""]]) {
      expect(() =>
        parseMnx({
          ...source,
          scores: [{ name: "Invalid", _x: { viritura: { autoHideEmptyParts: invalid } } }],
        }),
      ).toThrow(/autoHideEmptyParts/);
    }
  });

  it("preserves first-system and per-system auto-hide decisions", () => {
    const source = {
      mnx: { version: 1 },
      global: { measures: [] },
      parts: [],
      layouts: [],
      scores: [
        {
          name: "Conductor",
          _x: {
            viritura: {
              autoHideEmptyParts: ["flute"],
              autoHideEmptyStaves: { firstSystem: "show", keepVisible: [{ measure: "m5", parts: ["flute"] }] },
            },
          },
        },
      ],
    };
    expect(serializeMnx(parseMnx(source)).scores).toEqual(source.scores);
    for (const invalid of [{ firstSystem: "always" }, { keepVisible: [{ measure: "m1", parts: [] }] }]) {
      expect(() =>
        parseMnx({ ...source, scores: [{ name: "Invalid", _x: { viritura: { autoHideEmptyStaves: invalid } } }] }),
      ).toThrow(/autoHideEmptyStaves/);
    }
  });

  it("preserves an explicit empty beam list that suppresses auto-beaming", () => {
    const source = {
      mnx: { version: 1 },
      global: { measures: [{ time: { count: 2, unit: 4 } }] },
      parts: [
        {
          measures: [
            {
              beams: [],
              sequences: [
                {
                  content: [
                    { id: "e1", duration: { base: "eighth" }, notes: [{ pitch: { step: "C", octave: 4 } }] },
                    { id: "e2", duration: { base: "eighth" }, notes: [{ pitch: { step: "D", octave: 4 } }] },
                  ],
                },
              ],
            },
          ],
        },
      ],
    };

    const serialized = serializeMnx(parseMnx(source));
    expect(serialized.parts[0]!.measures[0]!.beams).toEqual([]);
  });

  it("preserves a multi-note tremolo individual duration", () => {
    const source = {
      mnx: { version: 1 },
      global: { measures: [{ time: { count: 4, unit: 4 } }] },
      parts: [
        {
          measures: [
            {
              sequences: [
                {
                  content: [
                    {
                      type: "tremolo",
                      marks: 2,
                      outer: { duration: { base: "quarter" }, multiple: 2 },
                      individualDuration: { base: "quarter" },
                      content: [
                        { duration: { base: "half" }, notes: [{ pitch: { step: "C", octave: 4 } }] },
                        { duration: { base: "half" }, notes: [{ pitch: { step: "E", octave: 4 } }] },
                      ],
                    },
                  ],
                },
              ],
            },
          ],
        },
      ],
    };
    const serialized = serializeMnx(parseMnx(source));
    const tremolo = serialized.parts[0]!.measures[0]!.sequences![0]!.content[0] as Record<string, unknown>;
    expect(tremolo["individualDuration"]).toEqual({ base: "quarter" });
  });

  it("should have MNX example files to test", () => {
    expect(mnxFixtures.length).toBeGreaterThan(0);
  });

  for (const file of mnxFixtures) {
    it(
      `round-trips ${file.name}`,
      () => {
        const raw = fs.readFileSync(file.path, "utf-8");
        const originalJson = JSON.parse(raw);

        // First parse
        const score1 = parseMnx(originalJson);

        // Serialize back to JSON
        const serialized = serializeMnx(score1);

        // Second parse
        const score2 = parseMnx(serialized);

        // The two Score objects must be identical
        expect(score2).toEqual(score1);
      },
      file.timeout,
    );
  }
});

describe("MNX serialize → parse produces valid JSON", () => {
  for (const file of mnxFixtures) {
    it(
      `serializes ${file.name} to valid JSON`,
      () => {
        const raw = fs.readFileSync(file.path, "utf-8");
        const originalJson = JSON.parse(raw);
        const score = parseMnx(originalJson);
        const serialized = serializeMnx(score);

        // Must be serializable to JSON string and back
        const jsonStr = JSON.stringify(serialized);
        expect(() => JSON.parse(jsonStr)).not.toThrow();
      },
      file.timeout,
    );
  }
});

describe("MNX sound-profile extension round-trip", () => {
  it("preserves a stable part-ID-keyed source assignment", () => {
    const source = {
      mnx: { version: 1 },
      global: { measures: [] },
      parts: [
        { id: "clarinet-1", name: "Clarinet", measures: [] },
        { id: "tuba-1", name: "Tuba", measures: [] },
      ],
      _x: {
        viritura: {
          soundProfile: {
            profileId: "viritura-sounds",
            profileVersion: 1,
            parts: { "clarinet-1": { sourceId: "brass.tuba-primary" } },
          },
        },
      },
    };

    const parsed = parseMnx(source);
    expect(parsed.soundProfile).toEqual(source._x.viritura.soundProfile);
    expect(serializeMnx(parsed)).toMatchObject({
      _x: { viritura: { soundProfile: source._x.viritura.soundProfile } },
    });
    expect(parseMnx(serializeMnx(parsed))).toEqual(parsed);
  });
});

describe("MNX round-trip preserves editor wiring fields", () => {
  it("preserves repeat/ending, clef changes, accidentalDisplay, ties/slurs, and navigation symbols", () => {
    const source = {
      mnx: { version: 1 },
      global: {
        measures: [
          {
            time: { count: 4, unit: 4 },
            repeatStart: { times: 2 },
            ending: { duration: 1, numbers: [1], open: true },
            segno: { location: { fraction: [0, 1] }, glyph: "segno" },
            _x: {
              viritura: {
                markerText: { segno: { content: [{ text: "from here" }], placement: "after" } },
              },
            },
          },
          {
            repeatEnd: { times: 2 },
            jump: { type: "dcAlCoda", location: { fraction: [1, 1] } },
            coda: { location: { fraction: [1, 1] } },
            _x: {
              viritura: {
                markerText: {
                  jump: { content: [{ text: "Return to the segno" }], placement: "after" },
                  coda: { content: [{ text: "To Coda" }], placement: "before" },
                },
              },
            },
          },
        ],
      },
      parts: [
        {
          name: "Violin",
          measures: [
            {
              clefs: [{ clef: { sign: "G", staffPosition: -2 } }],
              sequences: [
                {
                  content: [
                    {
                      type: "event",
                      id: "ev1",
                      duration: { base: "half" },
                      notes: [
                        {
                          id: "n1",
                          pitch: { step: "F", octave: 4, alter: 1 },
                          ties: [{ target: "n2", side: "up" }],
                          accidentalDisplay: {
                            show: true,
                            force: true,
                            enclosure: { symbol: "parentheses" },
                          },
                        },
                      ],
                      slurs: [{ target: "ev2", side: "down" }],
                    },
                    {
                      type: "event",
                      id: "ev2",
                      duration: { base: "half" },
                      notes: [{ id: "n2", pitch: { step: "F", octave: 4, alter: 1 } }],
                    },
                  ],
                },
              ],
            },
            {
              clefs: [{ clef: { sign: "F", staffPosition: 2 } }],
              sequences: [
                {
                  content: [{ type: "event", duration: { base: "whole" }, rest: {} }],
                },
              ],
            },
          ],
        },
      ],
    };

    // `repeatStart.times` is a retained legacy extension, so this broad wiring
    // fixture intentionally uses the lenient path on both round-trip legs.
    const parsed1 = parseMnxWithDiagnostics(source).score;
    const serialized = serializeMnx(parsed1);
    const parsed2 = parseMnxWithDiagnostics(serialized).score;

    expect(parsed2).toEqual(parsed1);
    expect(serialized.global.measures[0]!.repeatStart).toEqual({ times: 2 });
    expect(serialized.global.measures[0]!.ending).toEqual({ duration: 1, numbers: [1], open: true });
    expect(serialized.global.measures[0]!.segno).toEqual({
      location: { fraction: [0, 1] },
      glyph: "segno",
    });
    expect(serialized.global.measures[1]!.repeatEnd).toEqual({ times: 2 });
    expect(serialized.global.measures[1]!.jump).toEqual({
      type: "dcAlCoda",
      location: { fraction: [1, 1] },
    });
    expect(serialized.global.measures[1]!.coda).toEqual({ location: { fraction: [1, 1] } });
    expect(serialized.global.measures[1]!._x?.viritura?.jump).toBeUndefined();
    expect(serialized.global.measures[1]!._x?.viritura?.coda).toBeUndefined();
    expect(serialized.global.measures[0]!._x?.viritura?.markerText).toEqual({
      segno: { content: [{ text: "from here" }], placement: "after" },
    });
    expect(serialized.global.measures[1]!._x?.viritura?.markerText).toEqual({
      coda: { content: [{ text: "To Coda" }], placement: "before" },
      jump: { content: [{ text: "Return to the segno" }], placement: "after" },
    });
    expect(serialized.parts[0]!.measures[1]!.clefs![0]!.clef).toEqual({
      sign: "F",
      staffPosition: 2,
    });
    expect(serialized.parts[0]!.measures[0]!.sequences[0]!.content[0]!.notes![0]!.accidentalDisplay).toEqual({
      show: true,
      force: true,
      enclosure: { symbol: "parentheses" },
    });
    expect(serialized.parts[0]!.measures[0]!.sequences[0]!.content[0]!.notes![0]!.ties).toEqual([
      { target: "n2", side: "up" },
    ]);
    expect(serialized.parts[0]!.measures[0]!.sequences[0]!.content[0]!.slurs).toEqual([
      { target: "ev2", side: "down" },
    ]);
  });

  it("round-trips a native per-note notehead override", () => {
    const source = {
      mnx: { version: 1 },
      global: { measures: [{ time: { count: 4, unit: 4 } }] },
      parts: [
        {
          name: "Violin",
          measures: [
            {
              sequences: [
                {
                  content: [
                    {
                      type: "event",
                      duration: { base: "quarter" },
                      notes: [{ pitch: { step: "E", octave: 4 }, notehead: { shape: "diamond" } }],
                    },
                  ],
                },
              ],
            },
          ],
        },
      ],
    };

    const parsed1 = parseMnx(source);
    expect(parsed1.parts[0]!.measures[0]!.sequences[0]!.content[0]!.notes![0]!.notehead).toEqual({ shape: "diamond" });

    const serialized = serializeMnx(parsed1);
    const noteJson = serialized.parts[0]!.measures[0]!.sequences[0]!.content[0]!.notes![0]! as {
      notehead?: { shape: string };
      _x?: unknown;
    };
    expect(noteJson.notehead).toEqual({ shape: "diamond" });
    expect(noteJson._x).toBeUndefined();

    const parsed2 = parseMnx(serialized);
    expect(parsed2).toEqual(parsed1);
  });
});

describe("MNX round-trip preserves layout breaks", () => {
  it("keeps system and page locks in the score extension", () => {
    const input = {
      mnx: { version: 1 },
      global: { measures: [{ id: "m1" }, { id: "m2" }, { id: "m3" }] },
      parts: [{ name: "Violin", measures: [{ sequences: [] }, { sequences: [] }, { sequences: [] }] }],
      scores: [
        {
          name: "Violin",
          _x: {
            viritura: {
              layoutBreaks: [
                { measure: "m2", kind: "system" },
                { measure: "m3", kind: "page" },
              ],
            },
          },
        },
      ],
    };

    const parsed = parseMnx(input);
    expect(parsed.scores?.[0]?.layoutBreaks).toEqual([
      { measure: "m2", kind: "system" },
      { measure: "m3", kind: "page" },
    ]);
    expect(parseMnx(serializeMnx(parsed))).toEqual(parsed);
  });
});

describe("MNX round-trip preserves page-turn settings", () => {
  function buildScoreWithPageTurns(pageTurns: unknown) {
    return {
      mnx: { version: 1 },
      global: { measures: [{ time: { count: 4, unit: 4 } }] },
      parts: [
        {
          name: "Violin",
          measures: [
            {
              clefs: [{ clef: { sign: "G", staffPosition: -2 } }],
              sequences: [{ content: [{ duration: { base: "whole" }, notes: [{ pitch: { step: "C", octave: 4 } }] }] }],
            },
          ],
        },
      ],
      scores: [{ name: "Violin", _x: { viritura: { pageSetup: { pageTurns } } } }],
    };
  }

  it("preserves an enabled page-turn preset through parse → serialize → parse", () => {
    const score1 = parseMnx(buildScoreWithPageTurns({ enabled: true, preset: "professional" }));
    const score2 = parseMnx(serializeMnx(score1));
    expect(score2.scores?.[0]?.pageSetup?.pageTurns).toEqual({ enabled: true, preset: "professional" });
    expect(score2).toEqual(score1);
  });

  it("preserves an explicit disabled page-turn choice (does not drop to undefined)", () => {
    const score1 = parseMnx(buildScoreWithPageTurns({ enabled: false }));
    const score2 = parseMnx(serializeMnx(score1));
    expect(score2.scores?.[0]?.pageSetup?.pageTurns).toEqual({ enabled: false });
    expect(score2).toEqual(score1);
  });

  it("preserves every detailed page-turn setting and objective weight", () => {
    const pageTurns = {
      enabled: true,
      comfortableSecs: 7,
      vsSecs: 4,
      minAcceptableSecs: 2,
      targetFillFraction: 0.92,
      minFillFraction: 0.78,
      verticalJustifyThreshold: 0.68,
      allowPartialPages: false,
      allowIntentionalBlanks: false,
      titlePage: "always",
      firstPageRecto: false,
      emitVsMarks: false,
      defaultBpm: 72,
      weights: {
        density: 2,
        turn: 3,
        sparse: 4,
        titlePage: 5,
        blankPage: 6,
        timeMarking: 7,
      },
    };
    const score1 = parseMnx(buildScoreWithPageTurns(pageTurns));
    const score2 = parseMnx(serializeMnx(score1));

    expect(score2.scores?.[0]?.pageSetup?.pageTurns).toEqual(pageTurns);
    expect(score2).toEqual(score1);
  });
});

describe("MNX round-trip preserves layout profiles", () => {
  it("keeps named profiles, profile assignment, and sparse page overrides", () => {
    const doc = {
      mnx: { version: 1 },
      global: { measures: [{ time: { count: 4, unit: 4 } }] },
      parts: [
        {
          name: "Violin",
          measures: [
            {
              clefs: [{ clef: { sign: "G", staffPosition: -2 } }],
              sequences: [{ content: [{ duration: { base: "whole" }, notes: [{ pitch: { step: "C", octave: 4 } }] }] }],
            },
          ],
        },
      ],
      scores: [
        {
          name: "Violin",
          _x: {
            viritura: {
              pageSetupRole: "part",
              layoutProfile: "large",
              pageSetup: { margins: { left: 22 } },
            },
          },
        },
      ],
      _x: {
        viritura: {
          pageSetupDefaults: { part: { spatiumMm: 1.75 } },
          instrumentNameDisplayDefaults: { part: { firstSystem: "hidden", subsequentSystems: "short" } },
          layoutProfiles: [{ id: "large", name: "Large print", role: "part", pageSetup: { spatiumMm: 2 } }],
        },
      },
    };
    const score1 = parseMnx(doc);
    expect(score1.pageSetupDefaults).toEqual({ part: { spatiumMm: 1.75 } });
    expect(score1.instrumentNameDisplayDefaults).toEqual({
      part: { firstSystem: "hidden", subsequentSystems: "short" },
    });
    expect(score1.layoutProfiles?.[0]?.name).toBe("Large print");
    expect(score1.scores?.[0]?.layoutProfile).toBe("large");
    expect(score1.scores?.[0]?.pageSetup).toEqual({ margins: { left: 22 } });

    const serialized = serializeMnx(score1);
    expect(validateRawScore(serialized).ok).toBe(true);
    expect(parseMnx(serialized)).toEqual(score1);
  });
});
