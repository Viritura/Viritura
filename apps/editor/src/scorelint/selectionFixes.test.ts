import { describe, expect, it } from "vitest";
import type { NoteEvent, Score } from "@viritura/core";
import type { Selection } from "../store/selectionStore";
import type { IssueAnchor, ScoreIssue } from "./anchors";
import { selectionFixes } from "./selectionFixes";

function note(id: string): NoteEvent {
  return { type: "event", id, duration: { base: "whole" }, notes: [{ pitch: { step: "C", octave: 4 } }] };
}

/** Two parts of three bars, one note per bar: part p, bar m holds `n{p}{m}`. */
const score: Score = {
  mnx: { version: 1 },
  global: { measures: [{ time: { count: 4, unit: 4 } }, {}, {}] },
  parts: [0, 1].map((p) => ({
    measures: [0, 1, 2].map((m) => ({ sequences: [{ content: [note(`n${p}${m}`)] }] })),
  })),
};

function issue(id: string, anchor: IssueAnchor | null, fixable = true): ScoreIssue {
  const finding = {
    ruleId: "rhythm/beam-boundary",
    severity: "warning" as const,
    message: id,
    location: { selector: "/" },
  };
  return {
    finding,
    anchor,
    proposal: fixable ? { ...finding, id, description: "Break the beam", patch: [] } : undefined,
  };
}

const issues = [
  issue("bar-p0m1", { measureIndex: 1, partIndex: 0 }),
  issue("note-p0m1", { measureIndex: 1, partIndex: 0, elementId: "p0/m1/s0/n01" }),
  issue("note-p1m1", { measureIndex: 1, partIndex: 1, elementId: "p1/m1/s0/n11" }),
  issue("bar-p0m2", { measureIndex: 2, partIndex: 0 }),
  issue("global-m1", { measureIndex: 1 }),
  issue("unfixable-p0m1", { measureIndex: 1, partIndex: 0 }, false),
  issue("unplaced", null),
];

const ids = (selection: Selection) => selectionFixes(issues, selection, score).map(({ id }) => id);

function bars(startPart: number, endPart: number, startMeasure: number, endMeasure: number): Selection {
  return {
    kind: "measure",
    startPartIndex: startPart,
    endPartIndex: endPart,
    startStaffIndex: startPart,
    endStaffIndex: endPart,
    startMeasure,
    endMeasure,
  };
}

describe("selectionFixes", () => {
  it("offers fixable findings anchored inside a bar selection", () => {
    expect(ids(bars(0, 0, 1, 1))).toEqual(["bar-p0m1", "note-p0m1"]);
    expect(ids(bars(0, 0, 1, 2))).toEqual(["bar-p0m1", "note-p0m1", "bar-p0m2"]);
  });

  it("counts a finding on every part only when every part is selected", () => {
    expect(ids(bars(0, 1, 1, 1))).toEqual(["bar-p0m1", "note-p0m1", "note-p1m1", "global-m1"]);
  });

  it("requires element findings to be on a picked element", () => {
    expect(ids({ kind: "single", elementId: "p0/m1/s0/n01", elementType: "event" })).toEqual(["bar-p0m1", "note-p0m1"]);
    expect(ids({ kind: "multi", elementIds: ["p0/m0/s0/n00", "p1/m1/s0/n11"] })).toEqual([
      "bar-p0m1",
      "note-p1m1",
      "global-m1",
    ]);
  });

  it("uses the range's bars and parts", () => {
    expect(ids({ kind: "range", startElementId: "p0/m1/s0/n01", endElementId: "p0/m2/s0/n02" })).toEqual([
      "bar-p0m1",
      "note-p0m1",
      "bar-p0m2",
    ]);
  });

  it("covers a Select All range that starts on a full-measure rest", () => {
    expect(ids({ kind: "range", startElementId: "p0/m0/s0/__auto_m0_v0_e0", endElementId: "p1/m2/s0/n12" })).toEqual([
      "bar-p0m1",
      "note-p0m1",
      "note-p1m1",
      "bar-p0m2",
      "global-m1",
    ]);
  });

  it("offers nothing without a selection or a score", () => {
    expect(ids({ kind: "none" })).toEqual([]);
    expect(selectionFixes(issues, bars(0, 1, 0, 2), null)).toEqual([]);
  });
});
