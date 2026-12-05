import { describe, expect, it } from "vitest";
import { migrateLegacyTextContent } from "../mnx/legacyTextContent";
import { parseMnx } from "../mnx/parser";
import { serializeMnx } from "../mnx/serializer";

function document(partMeasure: Record<string, unknown>) {
  return {
    mnx: { version: 1 },
    global: { measures: [{ id: "m1", time: { count: 4, unit: 4 } }] },
    parts: [{ id: "p1", measures: [{ sequences: [{ content: [] }], ...partMeasure }] }],
  };
}

describe("native part-measure positioned text", () => {
  it("preserves explicit staff and v58 unscoped placement without migration", () => {
    const text = [
      { id: "default", type: "expression", text: [{ text: "default" }], position: { fraction: [0, 1] } },
      { id: "auto", type: "expression", text: [{ text: "auto" }], position: { fraction: [1, 4] }, placement: "auto" },
      {
        id: "between",
        type: "expression",
        text: [{ text: "between" }],
        position: { fraction: [1, 2] },
        placement: "between",
      },
      {
        id: "above",
        type: "expression",
        text: [{ text: "above" }],
        position: { fraction: [3, 4] },
        placement: "above",
        staff: 1,
      },
      {
        id: "below",
        type: "expression",
        text: [{ text: "below" }],
        position: { fraction: [1, 1] },
        placement: "below",
        staff: 2,
      },
    ];
    const score = parseMnx(document({ text }));
    expect(score.parts[0]!.measures[0]!.expressions?.map(({ staff, placement }) => ({ staff, placement }))).toEqual([
      { staff: undefined, placement: undefined },
      { staff: undefined, placement: "auto" },
      { staff: undefined, placement: "between" },
      { staff: 1, placement: "above" },
      { staff: 2, placement: "below" },
    ]);
    expect(serializeMnx(score).parts[0]!.measures[0]!.text).toEqual(text);
  });

  it("round-trips native text, expression type, and Viritura chunk/item extensions", () => {
    const text = [
      {
        id: "direction-1",
        type: "expression",
        text: [{ text: "dolce", _x: { viritura: { style: { fontStyle: "italic" } } } }],
        position: { fraction: [1, 4] },
        _x: { viritura: { manualOffset: [1, -0.5], avoidCollisions: false } },
      },
    ];
    const score = parseMnx(document({ text }));
    expect(score.parts[0]?.measures[0]?.expressions?.[0]).toMatchObject({
      id: "direction-1",
      type: "expression",
      text: [{ text: "dolce", style: { fontStyle: "italic" } }],
      manualOffset: [1, -0.5],
      avoidCollisions: false,
    });

    const serialized = serializeMnx(score) as {
      parts: { measures: { text?: unknown[]; _x?: { viritura?: Record<string, unknown> } }[] }[];
    };
    expect(serialized.parts[0]?.measures[0]?.text).toEqual(text);
    expect(serialized.parts[0]?.measures[0]?._x?.viritura?.["expressions"]).toBeUndefined();
  });

  it("round-trips separate text and SMuFL styles on a native glyph chunk", () => {
    const text = [
      {
        type: "expression",
        text: [
          {
            type: "smufl",
            glyphs: ["dynamicPiano"],
            _x: { viritura: { style: { weight: "bold" }, smuflStyle: { color: "#ff0000" } } },
          },
        ],
        position: { fraction: [0, 1] },
      },
    ];
    const score = parseMnx(document({ text }));
    expect(score.parts[0]?.measures[0]?.expressions?.[0]?.text).toEqual([
      { glyphs: ["dynamicPiano"], style: { weight: "bold" }, smuflStyle: { color: "#ff0000" } },
    ]);

    const serialized = serializeMnx(score) as { parts: { measures: { text?: unknown[] }[] }[] };
    expect(serialized.parts[0]?.measures[0]?.text).toEqual(text);
    expect(parseMnx(serialized).parts[0]?.measures[0]?.expressions?.[0]?.text).toEqual(
      score.parts[0]?.measures[0]?.expressions?.[0]?.text,
    );
  });

  it("repairs vendor-shaped chunks written into native positioned text", () => {
    // Earlier MusicXML conversions wrote chunk-level `style` and untyped glyph
    // runs into native `text`, which the MNX schema rejects.
    const text = [
      {
        type: "expression",
        text: [
          { text: "rit.", style: { fontStyle: "italic" } },
          { glyphs: ["dynamicPiano"], smuflStyle: { color: "#ff0000" } },
        ],
        position: { fraction: [0, 1] },
      },
    ];
    const score = parseMnx(document({ text }));
    expect(score.parts[0]?.measures[0]?.expressions?.[0]?.text).toEqual([
      { text: "rit.", style: { fontStyle: "italic" } },
      { glyphs: ["dynamicPiano"], smuflStyle: { color: "#ff0000" } },
    ]);

    const serialized = serializeMnx(score) as { parts: { measures: { text?: { text: unknown }[] }[] }[] };
    expect(serialized.parts[0]?.measures[0]?.text?.[0]?.text).toEqual([
      { text: "rit.", _x: { viritura: { style: { fontStyle: "italic" } } } },
      { type: "smufl", glyphs: ["dynamicPiano"], _x: { viritura: { smuflStyle: { color: "#ff0000" } } } },
    ]);
  });

  it("preserves existing nonconflicting extension data during migration", () => {
    const input = document({
      text: [
        {
          text: [
            {
              text: "dolce",
              style: { fontStyle: "italic" },
              _x: { other: { value: 1 }, viritura: { smuflStyle: { color: "#ff0000" } } },
            },
          ],
        },
      ],
    });
    const original = structuredClone(input);
    const migrated = migrateLegacyTextContent(input);
    expect(input).toEqual(original);
    expect(migrated).toMatchObject({
      parts: [
        {
          measures: [
            {
              text: [
                {
                  text: [
                    {
                      text: "dolce",
                      _x: {
                        other: { value: 1 },
                        viritura: { style: { fontStyle: "italic" }, smuflStyle: { color: "#ff0000" } },
                      },
                    },
                  ],
                },
              ],
            },
          ],
        },
      ],
    });
  });

  it.each([
    ["invalid extension container", { _x: "invalid" }],
    ["invalid Viritura extension", { _x: { viritura: "invalid" } }],
    ["conflicting styles", { _x: { viritura: { style: { weight: "bold" } } } }],
  ])("rejects a legacy chunk with %s instead of discarding it", (_description, existing) => {
    const input = document({ text: [{ text: [{ text: "dolce", style: { fontStyle: "italic" }, ...existing }] }] });
    const original = structuredClone(input);
    expect(migrateLegacyTextContent(input)).toEqual(original);
    expect(() => parseMnx(input)).toThrow("MNX schema validation failed");
    expect(input).toEqual(original);
  });

  it("rejects the retired Viritura expressions extension", () => {
    const legacy = { text: [{ text: "dolce" }], position: { fraction: [1, 4] } };
    expect(() => parseMnx(document({ _x: { viritura: { expressions: [legacy] } } }))).toThrow();
  });
});
