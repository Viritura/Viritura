import { describe, expect, it } from "vitest";
import type { LayoutContent, Score } from "@viritura/core";

import { buildScoreEntries } from "../scoreSwitcher/scoreEntries";

function staff(part: string, labelled = false): LayoutContent {
  return { type: "staff", sources: [{ part, ...(labelled ? { labelRef: { ref: "auto" } } : {}) }] } as LayoutContent;
}

function scoreFixture(): Score {
  return {
    global: { measures: [] },
    parts: [
      { id: "pno", name: "Piano", measures: [] },
      { id: "sop", name: "Soprano", measures: [] },
      { id: "alto", name: "Alto", measures: [] },
    ],
    layouts: [
      { id: "keyboard.piano", content: [staff("pno"), staff("pno")] },
      { id: "choir", content: [staff("sop", true), staff("alto", true)] },
    ],
    scores: [
      { name: "Piano", layout: "keyboard.piano" },
      { name: "Choir Score", layout: "choir" },
    ],
  } as Score;
}

describe("buildScoreEntries", () => {
  it("groups a multi-staff single instrument as a part", () => {
    expect(buildScoreEntries(scoreFixture())[0]).toMatchObject({ name: "Piano", isScore: false });
  });

  it("groups a partial multi-part layout as a score", () => {
    expect(buildScoreEntries(scoreFixture())[1]).toMatchObject({ name: "Choir Score", isScore: true });
  });

  it("describes each layout's profile and custom settings", () => {
    const score = scoreFixture();
    score.scores![1] = { ...score.scores![1]!, pageSetupRole: "score", pageSetup: { spatiumMm: 2 } };
    expect(buildScoreEntries(score).map((entry) => entry.detail)).toEqual(["Part profile", "Score profile · 1 custom"]);
  });
});
