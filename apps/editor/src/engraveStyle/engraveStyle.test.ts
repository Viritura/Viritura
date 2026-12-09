import { describe, expect, it } from "vitest";
import {
  DEFAULT_PART_PAGE_SETUP,
  pageTurnConfigForLayout,
  resolvePageTurnSettings,
  resolveScorePageSetup,
  type Score,
} from "@viritura/core";
import {
  PAGE_FIELDS,
  applyHouseStylePreset,
  assignLayoutProfile,
  clearDownstream,
  clearLayoutOverrides,
  copyPageFields,
  createLayoutProfile,
  deleteLayoutProfile,
  downstreamOverrides,
  layoutOverrides,
  promoteField,
  resetField,
  setLayoutRole,
  setPageValues,
  updatePageTurns,
} from "./index";

const staffSize = PAGE_FIELDS.find((field) => field.id === "staffSize")!;
const topMargin = PAGE_FIELDS.find((field) => field.id === "marginTop")!;
const pageTurns = PAGE_FIELDS.find((field) => field.id === "pageTurns")!;

function project(): Score {
  return {
    parts: [],
    scores: [
      { name: "Full score", pageSetupRole: "score" },
      { name: "Violin I", pageSetupRole: "part" },
      { name: "Cello", pageSetupRole: "part" },
    ],
  } as unknown as Score;
}

describe("engrave style cascade", () => {
  it("propagates a profile change to every layout that does not override the field", () => {
    let score = setPageValues(project(), { kind: "layout", index: 2 }, { spatiumMm: 2 });
    score = setPageValues(score, { kind: "profile", role: "part" }, { spatiumMm: 1.5 });

    expect(resolveScorePageSetup(score, 1).spatiumMm).toBe(1.5);
    expect(resolveScorePageSetup(score, 2).spatiumMm).toBe(2);
    expect(resolveScorePageSetup(score, 0).spatiumMm).not.toBe(1.5);
    expect(downstreamOverrides(score, { kind: "profile", role: "part" }, staffSize)).toEqual([2]);
  });

  it("keeps sibling margins when one side is set and reset", () => {
    const scope = { kind: "layout", index: 1 } as const;
    let score = setPageValues(project(), scope, { margins: { top: 30 } });
    score = setPageValues(score, scope, { margins: { left: 5 } });
    expect(score.scores![1]!.pageSetup).toEqual({ margins: { top: 30, left: 5 } });

    score = resetField(score, scope, topMargin);
    expect(score.scores![1]!.pageSetup).toEqual({ margins: { left: 5 } });
    expect(resolveScorePageSetup(score, 1).margins.top).toBe(DEFAULT_PART_PAGE_SETUP.margins.top);
  });

  it("moves a layout value to its profile and clears the layout copy", () => {
    let score = setPageValues(project(), { kind: "layout", index: 1 }, { spatiumMm: 1.75 });
    score = promoteField(score, { kind: "layout", index: 1 }, staffSize);

    expect(score.scores![1]!.pageSetup).toBeUndefined();
    expect(score.pageSetupDefaults?.part).toEqual({ spatiumMm: 1.75 });
    expect(resolveScorePageSetup(score, 2).spatiumMm).toBe(1.75);
  });

  it("clears downstream overrides only for layouts using the profile", () => {
    let score = setPageValues(project(), { kind: "layout", index: 0 }, { spatiumMm: 2 });
    score = setPageValues(score, { kind: "layout", index: 1 }, { spatiumMm: 2 });
    score = clearDownstream(score, { kind: "profile", role: "part" }, staffSize);

    expect(score.scores![0]!.pageSetup).toEqual({ spatiumMm: 2 });
    expect(score.scores![1]!.pageSetup).toBeUndefined();
  });

  it("creates, assigns, and deletes named profiles without losing layout overrides", () => {
    const created = createLayoutProfile(project(), "part", "Large print");
    let score = setPageValues(created.score, created.profile, { spatiumMm: 2 });
    score = assignLayoutProfile(score, 1, created.profile);
    score = setPageValues(score, { kind: "layout", index: 1 }, { margins: { top: 40 } });
    expect(resolveScorePageSetup(score, 1).spatiumMm).toBe(2);
    expect(resolveScorePageSetup(score, 2).spatiumMm).toBe(DEFAULT_PART_PAGE_SETUP.spatiumMm);

    score = deleteLayoutProfile(score, created.profile.id!);
    expect(score.layoutProfiles).toBeUndefined();
    expect(score.scores![1]!.layoutProfile).toBeUndefined();
    expect(resolveScorePageSetup(score, 1)).toMatchObject({
      spatiumMm: DEFAULT_PART_PAGE_SETUP.spatiumMm,
      margins: { top: 40 },
    });
  });

  it("resets the profile when a layout changes type", () => {
    const created = createLayoutProfile(project(), "part", "Large print");
    let score = assignLayoutProfile(created.score, 1, created.profile);
    score = setLayoutRole(score, 1, "score");

    expect(score.scores![1]).toMatchObject({ pageSetupRole: "score" });
    expect(score.scores![1]!.layoutProfile).toBeUndefined();
  });

  it("summarizes, copies, and clears layout overrides", () => {
    let score = setPageValues(project(), { kind: "layout", index: 1 }, { spatiumMm: 2, margins: { top: 9 } });
    score = {
      ...score,
      scores: score.scores!.map((view, i) => (i === 1 ? { ...view, barNumbers: { frequency: "everyBar" } } : view)),
    };
    expect(layoutOverrides(score, 1)).toMatchObject({ page: ["Staff size", "Top margin"], barNumbers: 1, total: 3 });

    score = copyPageFields(score, { kind: "layout", index: 1 }, [2], [staffSize]);
    expect(score.scores![2]!.pageSetup).toEqual({ spatiumMm: 2 });

    score = clearLayoutOverrides(score, 1);
    expect(layoutOverrides(score, 1).total).toBe(0);
  });

  it("reports saved part labels as overrides and resets them to the built-in house style", () => {
    const score: Score = {
      mnx: { version: 1 },
      global: { measures: [] },
      parts: [{ id: "cello", name: "Violoncellos", measures: [] }],
      layouts: [{ id: "part", content: [{ type: "staff", labelRef: { ref: "auto" }, sources: [{ part: "cello" }] }] }],
      scores: [
        {
          name: "Violoncellos",
          layout: "part",
          pageSetupRole: "part",
          layoutBreaks: [{ measure: "m1", kind: "page" }],
        },
      ],
    };
    expect(layoutOverrides(score, 0)).toMatchObject({ instrumentLabels: 1, total: 1 });

    const reset = clearLayoutOverrides(score, 0);

    expect(layoutOverrides(reset, 0)).toMatchObject({ instrumentLabels: 0, total: 0 });
    expect(reset.layouts![0]!.content).toEqual([{ type: "staff", sources: [{ part: "cello" }] }]);
    expect(reset.scores![0]!.layoutBreaks).toEqual(score.scores![0]!.layoutBreaks);
    expect(score.layouts![0]!.content[0]).toHaveProperty("labelRef", { ref: "auto" });
  });

  it("counts explicit instrument-label overrides even when they match the house style", () => {
    const score = project();
    score.scores![1]!.instrumentNameDisplay = { firstSystem: "hidden", subsequentSystems: "hidden" };
    expect(layoutOverrides(score, 1)).toMatchObject({ instrumentLabels: 1, total: 1 });

    const reset = clearLayoutOverrides(score, 1);
    expect(reset.scores![1]!.instrumentNameDisplay).toBeUndefined();
    expect(layoutOverrides(reset, 1).total).toBe(0);
  });

  it("copies effective page turns across profiles, including off and automatic binding", () => {
    let score = setPageValues(
      project(),
      { kind: "profile", role: "part" },
      {
        pageTurns: { enabled: true, preset: "professional", comfortableSecs: 12, firstPageRecto: false },
      },
    );
    const fromPart = copyPageFields(score, { kind: "layout", index: 2 }, [0], [pageTurns]);
    expect(pageTurnConfigForLayout(resolveScorePageSetup(fromPart, 0).pageTurns)).toEqual(
      pageTurnConfigForLayout(resolveScorePageSetup(score, 2).pageTurns),
    );
    score = copyPageFields(score, { kind: "layout", index: 0 }, [1], [pageTurns]);
    expect(score.scores![1]!.pageSetup?.pageTurns).toMatchObject({
      enabled: false,
      preset: "relaxed",
      firstPageRecto: null,
    });
    expect(pageTurnConfigForLayout(resolveScorePageSetup(score, 1).pageTurns)).toEqual(
      pageTurnConfigForLayout(resolveScorePageSetup(score, 0).pageTurns),
    );
    score = copyPageFields(score, { kind: "layout", index: 1 }, [2], [pageTurns]);
    expect(resolvePageTurnSettings(resolveScorePageSetup(score, 2).pageTurns)).toEqual(
      resolvePageTurnSettings(resolveScorePageSetup(score, 1).pageTurns),
    );
  });

  it("promotes page turns without deleting unrelated profile settings and weights", () => {
    let score = setPageValues(
      project(),
      { kind: "profile", role: "part" },
      {
        pageTurns: { enabled: true, titlePage: "always", comfortableSecs: 8, weights: { density: 4, turn: 3 } },
      },
    );
    score = setPageValues(
      score,
      { kind: "layout", index: 1 },
      {
        pageTurns: { enabled: true, minAcceptableSecs: 4, weights: { turn: 5 } },
      },
    );
    score = promoteField(score, { kind: "layout", index: 1 }, pageTurns);
    expect(score.pageSetupDefaults?.part?.pageTurns).toEqual({
      enabled: true,
      titlePage: "always",
      comfortableSecs: 8,
      minAcceptableSecs: 4,
      weights: { density: 4, turn: 5 },
    });
    expect(score.scores![1]!.pageSetup).toBeUndefined();
    expect(resolveScorePageSetup(score, 2).pageTurns).toMatchObject({ titlePage: "always", comfortableSecs: 8 });
  });

  it("applies house presets without touching layout overrides", () => {
    const score = setPageValues(project(), { kind: "layout", index: 1 }, { spatiumMm: 2 });
    const film = applyHouseStylePreset(score, "film", 0);

    expect(film.pageSetupDefaults?.score?.orientation).toBe("portrait");
    expect(film.barNumbers?.frequency).toBe("everyBar");
    expect(film.scores![1]!.pageSetup).toEqual({ spatiumMm: 2 });

    const classical = applyHouseStylePreset(film, "classical", 0);
    expect(classical.pageSetupDefaults).toBeUndefined();
    expect(classical.timeSignatures).toBeUndefined();
  });
});

describe("page turn layers", () => {
  it("stores only changed page-turn values so the rest keeps following the profile", () => {
    let score = setPageValues(
      project(),
      { kind: "profile", role: "part" },
      {
        pageTurns: { enabled: true, comfortableSecs: 6 },
      },
    );
    score = updatePageTurns(score, { kind: "layout", index: 2 }, (current) => ({
      ...current,
      minAcceptableSecs: current.minAcceptableSecs + 1,
      weights: { ...current.weights, turn: current.weights.turn + 1 },
    }));
    const stored = score.scores?.[2]?.pageSetup?.pageTurns;
    expect(Object.keys(stored ?? {}).sort()).toEqual(["enabled", "minAcceptableSecs", "weights"]);
    expect(Object.keys(stored?.weights ?? {})).toEqual(["turn"]);

    score = setPageValues(
      score,
      { kind: "profile", role: "part" },
      {
        pageTurns: { enabled: true, comfortableSecs: 9 },
      },
    );
    expect(resolveScorePageSetup(score, 2).pageTurns?.comfortableSecs).toBe(9);
    expect(updatePageTurns(score, { kind: "layout", index: 1 }, (current) => current)).toBe(score);
  });
});
