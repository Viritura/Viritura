import { describe, expect, it } from "vitest";
import type { LayoutContent, LayoutDefinition, Score, ScoreDefinition } from "@viritura/core";
import {
  changeScoreInstrumentNameDisplay,
  effectiveInstrumentNameDisplay,
  instrumentNameDisplayLayoutIds,
  resetScoreInstrumentNameDisplay,
  setHouseInstrumentNameDisplay,
  setScoreInstrumentNameDisplay,
} from "./instrumentNameDisplay";

function documentWith(layouts: LayoutDefinition[], scores: ScoreDefinition[]): Score {
  return {
    mnx: { version: 1 },
    global: { measures: [] },
    parts: ["fl", "ob", "vn", "pno"].map((id) => ({ id, name: id, measures: [] })),
    layouts,
    scores,
  };
}

function policyOf(content: LayoutContent[], view: ScoreDefinition = {}) {
  const { source: _source, ...policy } = effectiveInstrumentNameDisplay(
    documentWith([{ id: "base", content }], [{ ...view, layout: "base" }]),
    0,
  );
  return policy;
}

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
    expect(policyOf(content, {})).toEqual({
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
    expect(policyOf(mixed, {})).toEqual({ firstSystem: "custom", subsequentSystems: "custom" });
    const literal: LayoutContent[] = [{ type: "staff", sources: [{ part: "fl", label: "Solo" }] }];
    expect(policyOf(literal, {})).toEqual({ firstSystem: "custom", subsequentSystems: "custom" });
    const multiple: LayoutContent[] = [
      {
        type: "staff",
        sources: [
          { part: "fl", labelRef: {} },
          { part: "ob", labelRef: {} },
        ],
      },
    ];
    expect(policyOf(multiple, {})).toEqual({ firstSystem: "custom", subsequentSystems: "custom" });
    const targeted: LayoutContent[] = [
      {
        type: "staff",
        labelRef: { target: "ob" },
        sources: [{ part: "fl" }],
      },
    ];
    expect(policyOf(targeted, {})).toEqual({ firstSystem: "custom", subsequentSystems: "custom" });
  });

  it("writes canonical standard-MNX references without mutating the source layout", () => {
    const original = structuredClone(content);
    const updated = setScoreInstrumentNameDisplay([{ id: "base", content }], [{ layout: "base" }], 0, {
      firstSystem: "short",
      subsequentSystems: "short",
    });
    expect(policyOf(updated.layouts[0]!.content, updated.scores[0]!)).toEqual({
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
    expect(updated.scores[0]!.instrumentNameDisplay).toEqual({ firstSystem: "hidden", subsequentSystems: "hidden" });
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
    expect(policyOf(labelledGroup, {})).toEqual({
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
    expect(policyOf(updated.layouts[0]!.content, updated.scores[0]!)).toEqual({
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
    expect(policyOf(content, {})).toEqual({ firstSystem: "full", subsequentSystems: "short" });
    const updated = setScoreInstrumentNameDisplay([{ id: "base", content }], [{ layout: "base" }], 0, {
      firstSystem: "hidden",
      subsequentSystems: "hidden",
    });
    expect(updated.layouts[0]!.content[0]).toMatchObject({ label: "Woodwinds", showGroupName: true });
    expect(policyOf(updated.layouts[0]!.content, updated.scores[0]!)).toEqual({
      firstSystem: "hidden",
      subsequentSystems: "hidden",
    });
  });

  it("resolves an override first, then the house style for the view's role, then the layout labels", () => {
    const score = { type: "staff" as const, labelRef: { ref: "auto" as const }, sources: [{ part: "fl" }] };
    const document = documentWith(
      [
        { id: "full", content: [score, { type: "staff", sources: [{ part: "ob" }] }] },
        { id: "part", content: [{ type: "staff", labelRef: { ref: "auto" }, sources: [{ part: "vn" }] }] },
      ],
      [{ layout: "full", pageSetupRole: "score" }, { layout: "part" }],
    );
    expect(effectiveInstrumentNameDisplay(document, 1)).toEqual({
      firstSystem: "full",
      subsequentSystems: "short",
      source: "layout",
    });

    const housed = {
      ...document,
      instrumentNameDisplayDefaults: { part: { firstSystem: "hidden", subsequentSystems: "hidden" } },
    } as Score;
    expect(effectiveInstrumentNameDisplay(housed, 1)).toMatchObject({ firstSystem: "hidden", source: "house" });
    expect(effectiveInstrumentNameDisplay(housed, 0).source).toBe("layout");

    const overridden = setScoreInstrumentNameDisplay(housed.layouts!, housed.scores!, 1, {
      firstSystem: "full",
      subsequentSystems: "full",
    });
    expect(effectiveInstrumentNameDisplay({ ...housed, ...overridden }, 1)).toEqual({
      firstSystem: "full",
      subsequentSystems: "full",
      source: "override",
    });
  });

  it("applies a house style to inheriting views of its role and stores the project default", () => {
    const document = documentWith(
      [
        { id: "full", content: [{ type: "staff", labelRef: { ref: "auto" }, sources: [{ part: "fl" }] }] },
        { id: "vn", content: [{ type: "staff", labelRef: { ref: "auto" }, sources: [{ part: "vn" }] }] },
        { id: "ob", content: [{ type: "staff", labelRef: { ref: "auto" }, sources: [{ part: "ob" }] }] },
      ],
      [
        { layout: "full", pageSetupRole: "score" },
        { layout: "vn" },
        { layout: "ob", instrumentNameDisplay: { firstSystem: "full", subsequentSystems: "short" } },
      ],
    );

    const hidden = setHouseInstrumentNameDisplay(document, "part", {
      firstSystem: "hidden",
      subsequentSystems: "hidden",
    });

    expect(hidden.instrumentNameDisplayDefaults).toEqual({
      part: { firstSystem: "hidden", subsequentSystems: "hidden" },
    });
    expect(hidden.layouts![0]).toBe(document.layouts![0]);
    expect(hidden.layouts![1]!.content).toEqual([{ type: "staff", sources: [{ part: "vn" }] }]);
    expect(hidden.layouts![2]).toBe(document.layouts![2]);

    const reset = setHouseInstrumentNameDisplay(hidden, "part", undefined);
    expect(reset.instrumentNameDisplayDefaults).toBeUndefined();
  });

  it("returns a view to the house style and rewrites its MNX labels", () => {
    const document = {
      ...documentWith(
        [{ id: "vn", content: [{ type: "staff", labelRef: { ref: "name" }, sources: [{ part: "vn" }] }] }],
        [{ layout: "vn", instrumentNameDisplay: { firstSystem: "full", subsequentSystems: "full" } }],
      ),
      instrumentNameDisplayDefaults: { part: { firstSystem: "short", subsequentSystems: "short" } },
    } as Score;

    const reset = resetScoreInstrumentNameDisplay(document, 0);

    expect(reset.scores![0]!.instrumentNameDisplay).toBeUndefined();
    expect(reset.layouts![0]!.content).toEqual([
      { type: "staff", labelRef: { ref: "shortName" }, sources: [{ part: "vn" }] },
    ]);
    expect(effectiveInstrumentNameDisplay(reset, 0).source).toBe("house");
  });

  it("resets a saved single-instrument group label without changing a shared sibling layout", () => {
    const document = documentWith(
      [
        {
          id: "shared",
          content: [
            {
              type: "group",
              symbol: "brace",
              label: "Piano",
              content: [{ type: "staff", sources: [{ part: "pno" }], labelRef: { ref: "auto" } }],
            },
          ],
        },
      ],
      [
        { layout: "shared", pageSetupRole: "part" },
        { layout: "shared", pageSetupRole: "part" },
      ],
    );
    const reset = resetScoreInstrumentNameDisplay(document, 0);

    expect(effectiveInstrumentNameDisplay(reset, 0)).toEqual({
      firstSystem: "hidden",
      subsequentSystems: "hidden",
      source: "house",
    });
    expect(effectiveInstrumentNameDisplay(reset, 1).source).toBe("layout");
    expect(reset.layouts![0]).toBe(document.layouts![0]);
    expect(reset.layouts![1]!.content[0]).toMatchObject({ type: "group", symbol: "brace" });
    expect(reset.layouts![1]!.content[0]).not.toHaveProperty("label");
  });

  it("treats a label targeting the staff's performer as a conventional reference", () => {
    const document: Score = {
      ...documentWith(
        [
          {
            id: "base",
            content: [
              {
                type: "staff",
                labelRef: { ref: "auto", target: "player" },
                sources: [{ part: "fl" }, { part: "ob" }],
              },
            ],
          },
        ],
        [{ layout: "base" }],
      ),
      performers: [{ id: "player", parts: ["fl", "ob"] }],
    };
    expect(effectiveInstrumentNameDisplay(document, 0)).toMatchObject({
      firstSystem: "full",
      subsequentSystems: "short",
    });
    const { performers: _performers, ...withoutPerformer } = document;
    expect(effectiveInstrumentNameDisplay(withoutPerformer, 0)).toMatchObject({ firstSystem: "custom" });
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

describe("performer label targets", () => {
  it("keeps a staff labelled by its performer when the display changes", () => {
    const performerContent: LayoutContent[] = [
      {
        type: "staff",
        labelRef: { target: "player-1", ref: "auto" },
        sources: [{ part: "fl" }, { part: "ob" }],
      },
    ];
    const document: Score = {
      ...documentWith([{ id: "base", content: performerContent }], [{ layout: "base" }]),
      performers: [{ id: "player-1", parts: ["fl", "ob"] }],
    };
    const updated = changeScoreInstrumentNameDisplay(document, 0, { firstSystem: "full", subsequentSystems: "full" });
    expect(updated.layouts?.[0]?.content[0]).toMatchObject({ labelRef: { target: "player-1", ref: "name" } });
  });
});
