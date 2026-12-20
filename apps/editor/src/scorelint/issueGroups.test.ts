import { expect, it } from "vitest";
import type { Score } from "@viritura/core";
import type { ScoreIssue } from "./anchors";
import { coverageLine, summarizeReasons } from "./coverageDigest";
import { compactLocation, groupIssues } from "./issueGroups";

const issue = (ruleId: string, severity: "error" | "warning" | "info", partIndex: number, measure: number) =>
  ({
    anchor: { partIndex, measureIndex: measure - 1 },
    finding: { ruleId, severity, message: ruleId, location: { selector: "/", measure: String(measure) } },
  }) as ScoreIssue;

const score = {
  parts: [
    { id: "P1", name: "Flute", shortName: "Fl." },
    { id: "P2", name: "Baritone Saxophone", shortName: "Bar. Sax." },
  ],
} as unknown as Score;

const issues = [
  issue("rhythm/beam-boundary", "info", 1, 146),
  issue("spelling/accidental-churn", "warning", 0, 12),
  issue("rhythm/beam-boundary", "info", 0, 145),
];
const allFilters = { severity: "all", measure: "", selectionOnly: false } as const;

it("groups findings by rule, part or severity with the worst severity first", () => {
  const byRule = groupIssues(issues, allFilters, "rule", score, null);
  expect(byRule.map((group) => [group.title, group.ruleId, group.issues.length])).toEqual([
    ["spelling/accidental-churn", "spelling/accidental-churn", 1],
    ["rhythm/beam-boundary", "rhythm/beam-boundary", 2],
  ]);
  expect(byRule[1].issues.map((item) => item.finding.location.measure)).toEqual(["145", "146"]);

  const byPart = groupIssues(issues, allFilters, "part", score, null);
  expect(byPart.map((group) => [group.title, group.severity, group.ruleId])).toEqual([
    ["Flute", "warning", undefined],
    ["Baritone Saxophone", "info", undefined],
  ]);
  expect(groupIssues(issues, allFilters, "severity", score, null).map((group) => group.title)).toEqual([
    "Warnings",
    "Info",
  ]);
  expect(groupIssues(issues, { ...allFilters, severity: "warning" }, "rule", score, null)).toHaveLength(1);
});

it("uses compact locations that omit the grouped part", () => {
  expect(compactLocation(issues[0], score, "rule")).toBe("m.146 · Bar. Sax.");
  expect(compactLocation(issues[0], score, "part")).toBe("m.146");
});

it("summarizes per-part coverage reasons instead of listing every part", () => {
  expect(
    summarizeReasons([
      "P10: no instrument range is available",
      "P11: no instrument range is available",
      "P25: instrument identity is unknown",
      "Native plug-in unavailable",
    ]),
  ).toEqual([
    "2 parts: no instrument range is available",
    "P25: instrument identity is unknown",
    "Native plug-in unavailable",
  ]);
  expect(
    coverageLine({
      schemaVersion: 1,
      sourceFormat: "mnx",
      findings: [],
      limitations: [],
      coverage: [
        { ruleId: "a", status: "checked" },
        { ruleId: "b", status: "partial" },
        { ruleId: "c", status: "notChecked" },
      ],
    }),
  ).toBe("1 checked · 1 partial · 1 not checked");
});
