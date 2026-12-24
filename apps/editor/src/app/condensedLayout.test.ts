import { describe, expect, it } from "vitest";
import type { LayoutContent, Part } from "@viritura/core";
import { buildCondensedLayoutContent } from "./condensedLayout";

describe("condensed instrument identity", () => {
  const content: LayoutContent[] = [
    {
      type: "group",
      symbol: "bracket",
      content: [
        { type: "staff", sources: [{ part: "ob1" }] },
        { type: "staff", sources: [{ part: "ob2" }] },
      ],
    },
  ];
  const parts: Part[] = [
    { id: "ob1", name: "Oboe 1", measures: [], _x: { viritura: { instrumentId: "wind.reed.oboe" } } },
    {
      id: "ob2",
      name: "Oboe in C",
      measures: [],
      _x: { viritura: { instrumentId: "wind.reed.oboe" } },
    },
  ];

  it("pairs oboes by catalog identity despite different display names", () => {
    expect(buildCondensedLayoutContent(content, parts)).toEqual([
      {
        type: "group",
        symbol: "bracket",
        content: [{ type: "staff", sources: [{ part: "ob1" }, { part: "ob2" }] }],
      },
    ]);
  });

  it("shares one staff label instead of labelling each condensed player", () => {
    const labelled = (refs: [string, string]): LayoutContent[] => [
      {
        type: "group",
        symbol: "bracket",
        content: refs.map((ref, index) => ({
          type: "staff" as const,
          sources: [{ part: `ob${index + 1}`, labelRef: { ref: ref as "auto" } }],
        })),
      },
    ];
    expect(buildCondensedLayoutContent(labelled(["auto", "auto"]), parts)).toEqual([
      {
        type: "group",
        symbol: "bracket",
        content: [{ type: "staff", labelRef: { ref: "auto" }, sources: [{ part: "ob1" }, { part: "ob2" }] }],
      },
    ]);
    const custom = buildCondensedLayoutContent(labelled(["auto", "shortName"]), parts);
    expect(custom[0]?.type === "group" && custom[0].content[0]).toMatchObject({
      sources: [{ labelRef: { ref: "auto" } }, { labelRef: { ref: "shortName" } }],
    });
  });

  it("does not pair matching names with different identities or intervals", () => {
    for (const second of [
      { ...parts[1]!, _x: { viritura: { instrumentId: "wind.reed.english-horn" } } },
      { ...parts[1]!, transposition: { interval: { halfSteps: 7, staffDistance: 4 } } },
    ]) {
      const result = buildCondensedLayoutContent(content, [parts[0]!, second]);
      expect(result[0]?.type === "group" && result[0].content).toHaveLength(2);
    }
  });

  it("retains name-based pairing for legacy parts without catalog identities", () => {
    expect(
      buildCondensedLayoutContent(
        content,
        parts.map((part, index) => ({
          ...part,
          name: `Oboe ${index + 1}`,
          _x: undefined,
        })),
      ),
    ).toEqual([
      {
        type: "group",
        symbol: "bracket",
        content: [{ type: "staff", sources: [{ part: "ob1" }, { part: "ob2" }] }],
      },
    ]);
  });

  it("keeps a performer's parts and shared doubling staves unpaired", () => {
    const withDoubling: LayoutContent[] = [
      {
        type: "group",
        symbol: "bracket",
        content: [
          { type: "staff", sources: [{ part: "ob1" }] },
          { type: "staff", sources: [{ part: "ob2" }, { part: "eh" }] },
          { type: "staff", sources: [{ part: "ob3" }] },
        ],
      },
    ];
    const doublingParts: Part[] = [
      ...parts,
      { id: "eh", name: "English Horn", measures: [], _x: { viritura: { instrumentId: "wind.reed.english-horn" } } },
      { id: "ob3", name: "Oboe 3", measures: [], _x: { viritura: { instrumentId: "wind.reed.oboe" } } },
    ];
    expect(buildCondensedLayoutContent(withDoubling, doublingParts, [{ parts: ["ob1", "ob3"] }])).toEqual(withDoubling);
  });

  it("keeps a top-level grand staff's staves separate", () => {
    const grandStaff: LayoutContent[] = [
      {
        type: "group",
        symbol: "brace",
        content: [
          { type: "staff", sources: [{ part: "pno", staff: 1 }] },
          { type: "staff", sources: [{ part: "pno", staff: 2 }] },
        ],
      },
    ];
    const piano: Part = {
      id: "pno",
      name: "Piano",
      measures: [],
      _x: { viritura: { instrumentId: "keyboard.piano" } },
    };
    expect(buildCondensedLayoutContent(grandStaff, [piano])).toEqual(grandStaff);
  });
});
