import { expect, it } from "vitest";
import type { Score } from "@viritura/core";
import type { ScoreIssue } from "./anchors";
import { coverageLine, coverageSections, summarizeReasons } from "./coverageDigest";
import { compactLocation, groupIssues, scorePartLabel } from "./issueGroups";
import type { Report } from "./report";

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

const report = (coverage: Report["coverage"]): Report => ({
  schemaVersion: 1,
  sourceFormat: "mnx",
  findings: [],
  limitations: [],
  coverage,
});

it("groups findings by rule or part with the worst severity first", () => {
  const byRule = groupIssues(issues, "all", "rule", score);
  expect(byRule.map((group) => [group.title, group.ruleId, group.issues.length])).toEqual([
    ["spelling/accidental-churn", "spelling/accidental-churn", 1],
    ["rhythm/beam-boundary", "rhythm/beam-boundary", 2],
  ]);
  expect(byRule[1].issues.map((item) => item.finding.location.measure)).toEqual(["145", "146"]);

  const byPart = groupIssues(issues, "all", "part", score);
  expect(byPart.map((group) => [group.title, group.severity, group.ruleId])).toEqual([
    ["Flute", "warning", undefined],
    ["Baritone Saxophone", "info", undefined],
  ]);
  expect(groupIssues(issues, "warning", "rule", score)).toHaveLength(1);
});

it("uses compact locations that omit the grouped part", () => {
  expect(compactLocation(issues[0], score, "rule")).toBe("m.146 · Bar. Sax.");
  expect(compactLocation(issues[0], score, "part")).toBe("m.146");
});

it("summarizes per-part coverage reasons and names a single part as the score does", () => {
  expect(
    summarizeReasons(
      [
        "P10: no instrument range is available",
        "P11: no instrument range is available",
        "P2: instrument identity is unknown",
        "P99: instrument identity is not set",
        "Native plug-in unavailable",
      ],
      scorePartLabel(score),
    ),
  ).toEqual([
    "2 parts: no instrument range is available",
    "Baritone Saxophone: instrument identity is unknown",
    "P99: instrument identity is not set",
    "Native plug-in unavailable",
  ]);
});

it("reports rules with no applicable material as not applicable rather than not checked", () => {
  const coverage = report([
    { ruleId: "a", status: "checked" },
    { ruleId: "b", status: "partial" },
    { ruleId: "c", status: "notChecked", reasons: ["voice order is not available"] },
    { ruleId: "d", status: "notChecked", reasons: ["No applicable material was available"] },
  ]);
  expect(coverageLine(coverage)).toBe("1 checked · 1 partial · 1 not checked · 1 not applicable");
  expect(coverageSections(coverage).map(({ status, rows }) => [status, rows.map((row) => row.key)])).toEqual([
    ["notChecked", ["c"]],
    ["partial", ["b"]],
    ["checked", ["a"]],
    ["notApplicable", ["d"]],
  ]);
});
