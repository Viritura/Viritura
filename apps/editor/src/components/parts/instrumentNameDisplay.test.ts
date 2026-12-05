import { describe, expect, it } from "vitest";
import type { LayoutContent } from "@viritura/core";
import {
  instrumentNameDisplayFor,
  instrumentNameDisplayLayoutIds,
  setScoreInstrumentNameDisplay,
} from "./instrumentNameDisplay";

const content: LayoutContent[] = [
  {
    type: "group",
    content: [
      { type: "staff", sources: [{ part: "fl", labelRef: { ref: "auto" } }] },
      { type: "staff", labelRef: { ref: "auto" }, sources: [{ part: "ob" }] },
    ],
  },
];

describe("instrument name display policy", () => {
  it("recognizes the conventional default across staff- and source-level MNX references", () => {
    expect(instrumentNameDisplayFor(content, {})).toEqual({
      firstSystem: "full",
      subsequentSystems: "short",
    });
  });

  it("recognizes mixed source references and literal source labels as custom", () => {
    const mixed: LayoutContent[] = [
      {
        type: "staff",
        sources: [
          { part: "fl", labelRef: { ref: "name" } },
          { part: "ob", labelRef: { ref: "shortName" } },
        ],
      },
    ];
    expect(instrumentNameDisplayFor(mixed, {})).toEqual({ firstSystem: "custom", subsequentSystems: "custom" });
    const literal: LayoutContent[] = [{ type: "staff", sources: [{ part: "fl", label: "Solo" }] }];
    expect(instrumentNameDisplayFor(literal, {})).toEqual({ firstSystem: "custom", subsequentSystems: "custom" });
    const multiple: LayoutContent[] = [
      {
        type: "staff",
        sources: [
          { part: "fl", labelRef: {} },
          { part: "ob", labelRef: {} },
        ],
      },
    ];
    expect(instrumentNameDisplayFor(multiple, {})).toEqual({ firstSystem: "custom", subsequentSystems: "custom" });
    const targeted: LayoutContent[] = [
      {
        type: "staff",
        labelRef: { target: "ob" },
        sources: [{ part: "fl" }],
      },
    ];
    expect(instrumentNameDisplayFor(targeted, {})).toEqual({ firstSystem: "custom", subsequentSystems: "custom" });
  });

  it("writes canonical standard-MNX references without mutating the source layout", () => {
    const original = structuredClone(content);
    const updated = setScoreInstrumentNameDisplay([{ id: "base", content }], [{ layout: "base" }], 0, {
      firstSystem: "short",
      subsequentSystems: "short",
    });
    expect(instrumentNameDisplayFor(updated.layouts[0]!.content, updated.scores[0]!)).toEqual({
      firstSystem: "short",
      subsequentSystems: "short",
    });
    expect(updated.layouts[0]!.content[0]).toMatchObject({
      content: [
        { labelRef: { ref: "shortName" }, sources: [{ part: "fl" }] },
        { labelRef: { ref: "shortName" }, sources: [{ part: "ob" }] },
      ],
    });
    expect(content).toEqual(original);
  });

  it("removes literal and referenced labels for the standard hidden policy", () => {
    const custom: LayoutContent[] = [
      {
        type: "staff",
        label: "Solo",
        sources: [{ part: "vn", label: "Source", labelRef: { ref: "auto" } }],
      },
    ];
    const updated = setScoreInstrumentNameDisplay([{ id: "base", content: custom }], [{ layout: "base" }], 0, {
      firstSystem: "hidden",
      subsequentSystems: "hidden",
    });
    expect(updated.scores[0]!.instrumentNameDisplay).toBeUndefined();
    expect(updated.layouts[0]!.content).toEqual([{ type: "staff", sources: [{ part: "vn" }] }]);
  });

  it("preserves group names and their visibility when applying an instrument-name policy", () => {
    const labelledGroup: LayoutContent[] = [
      {
        type: "group",
        symbol: "brace",
        label: "Piano",
        showGroupName: true,
        content: [{ type: "staff", sources: [{ part: "pno", labelRef: { ref: "auto" } }] }],
      },
    ];
    expect(instrumentNameDisplayFor(labelledGroup, {})).toEqual({
      firstSystem: "custom",
      subsequentSystems: "custom",
    });

    const updated = setScoreInstrumentNameDisplay([{ id: "base", content: labelledGroup }], [{ layout: "base" }], 0, {
      firstSystem: "hidden",
      subsequentSystems: "hidden",
    });
    expect(updated.layouts[0]!.content[0]).toMatchObject({ label: "Piano", showGroupName: true });
    expect(updated.scores[0]!.instrumentNameDisplay).toEqual({
      firstSystem: "hidden",
      subsequentSystems: "hidden",
    });
    expect(instrumentNameDisplayFor(updated.layouts[0]!.content, updated.scores[0]!)).toEqual({
      firstSystem: "hidden",
      subsequentSystems: "hidden",
    });

    const shown = setScoreInstrumentNameDisplay(updated.layouts, updated.scores, 0, {
      firstSystem: "full",
      subsequentSystems: "short",
    });
    expect(shown.layouts[0]!.content[0]).toMatchObject({ label: "Piano" });
    expect(shown.scores[0]!.instrumentNameDisplay).toEqual({ firstSystem: "full", subsequentSystems: "short" });
  });

  it("does not classify section names as custom instrument labels", () => {
    const content: LayoutContent[] = [
      {
        type: "group",
        label: "Woodwinds",
        showGroupName: true,
        content: [
          { type: "staff", labelRef: { ref: "auto" }, sources: [{ part: "fl" }] },
          { type: "staff", labelRef: { ref: "auto" }, sources: [{ part: "ob" }] },
        ],
      },
    ];
    expect(instrumentNameDisplayFor(content, {})).toEqual({ firstSystem: "full", subsequentSystems: "short" });
    const updated = setScoreInstrumentNameDisplay([{ id: "base", content }], [{ layout: "base" }], 0, {
      firstSystem: "hidden",
      subsequentSystems: "hidden",
    });
    expect(updated.layouts[0]!.content[0]).toMatchObject({ label: "Woodwinds", showGroupName: true });
    expect(instrumentNameDisplayFor(updated.layouts[0]!.content, updated.scores[0]!)).toEqual({
      firstSystem: "hidden",
      subsequentSystems: "hidden",
    });
  });

  it("finds every layout used by authored pages and systems", () => {
    expect(
      instrumentNameDisplayLayoutIds({
        layout: "base",
        pages: [
          {
            layout: "later",
            systems: [{ measure: "m1", layout: "first" }],
          },
        ],
      }),
    ).toEqual(new Set(["base", "first", "later"]));
  });

  it("applies a policy to every layout used by a score without changing unrelated layouts", () => {
    const layouts = ["base", "first", "later", "other"].map((id) => ({
      id,
      content: structuredClone(content),
    }));
    const updated = setScoreInstrumentNameDisplay(
      layouts,
      [
        {
          layout: "base",
          pages: [
            {
              layout: "later",
              systems: [{ measure: "m1", layout: "first" }],
            },
          ],
        },
      ],
      0,
      { firstSystem: "hidden", subsequentSystems: "full" },
    );

    expect(updated.scores[0]!.instrumentNameDisplay).toEqual({
      firstSystem: "hidden",
      subsequentSystems: "full",
    });
    expect(updated.layouts.slice(0, 3).every((layout) => layout.content[0])).toBe(true);
    expect(updated.layouts[3]).toBe(layouts[3]);
  });

  it("clones and repoints layouts shared with another score", () => {
    const layouts = [{ id: "shared", content: structuredClone(content) }];
    const scores = [
      { name: "Score", layout: "shared" },
      { name: "Part", layout: "shared" },
    ];

    const updated = setScoreInstrumentNameDisplay(layouts, scores, 0, {
      firstSystem: "hidden",
      subsequentSystems: "hidden",
    });

    expect(updated.layouts).toHaveLength(2);
    expect(updated.scores[0]!.layout).not.toBe("shared");
    expect(updated.scores[1]!.layout).toBe("shared");
    expect(updated.layouts.find((layout) => layout.id === "shared")!.content).toEqual(content);
    expect(updated.layouts.find((layout) => layout.id === updated.scores[0]!.layout)!.content).toEqual([
      {
        type: "group",
        content: [
          { type: "staff", sources: [{ part: "fl" }] },
          { type: "staff", sources: [{ part: "ob" }] },
        ],
      },
    ]);
  });

  it("remaps staff-change targets and nested IDs when cloning a shared page layout", () => {
    const layouts = [
      {
        id: "shared",
        content: [
          {
            type: "staff" as const,
            id: "staff",
            sources: [{ part: "fl", id: "source" }],
          },
        ],
      },
    ];
    const updated = setScoreInstrumentNameDisplay(
      layouts,
      [
        {
          pages: [
            {
              layout: "shared",
              systems: [
                {
                  measure: "m1",
                  staffChanges: [
                    {
                      staff: "staff",
                      start: { measure: "m1", position: { fraction: [0, 1] } },
                      sources: [{ part: "ob" }],
                    },
                  ],
                },
              ],
            },
          ],
        },
        { layout: "shared" },
      ],
      0,
      {
        firstSystem: "hidden",
        subsequentSystems: "hidden",
      },
    );
    const page = updated.scores[0]!.pages![0]!;
    const staff = updated.layouts.find((layout) => layout.id === page.layout)!.content[0]!;
    if (staff.type !== "staff") throw new Error("expected staff");
    expect(staff.id).not.toBe("staff");
    expect(staff.sources[0]!.id).not.toBe("source");
    expect(page.systems[0]!.staffChanges![0]!.staff).toBe(staff.id);
    expect(updated.layouts[0]).toBe(layouts[0]);
  });
});
