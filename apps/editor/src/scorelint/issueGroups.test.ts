import { expect, it } from "vitest";
import type { Score } from "@viritura/core";
import type { ScoreIssue } from "./anchors";
import { coverageLine, coverageSections, summarizeReasons } from "./coverageDigest";
import { SEVERITIES, groupIssues, precisionLabel, rowLocation, scorePartLabel, type IssueGroup } from "./issueGroups";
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

const all = new Set(SEVERITIES);

it("groups findings by rule or part with the worst severity first", () => {
  const byRule = groupIssues(issues, all, "rule", score);
  expect(byRule.map((group) => [group.title, group.ruleId, group.issues.length])).toEqual([
    ["spelling/accidental-churn", "spelling/accidental-churn", 1],
    ["rhythm/beam-boundary", "rhythm/beam-boundary", 2],
  ]);
  expect(byRule[1].issues.map((item) => item.finding.location.measure)).toEqual(["145", "146"]);

  const byPart = groupIssues(issues, all, "part", score);
  expect(byPart.map((group) => [group.title, group.severity, group.ruleId])).toEqual([
    ["Flute", "warning", undefined],
    ["Baritone Saxophone", "info", undefined],
  ]);
  expect(groupIssues(issues, new Set(["warning", "info"] as const), "rule", score)).toHaveLength(2);
  expect(groupIssues(issues, new Set(), "rule", score)).toEqual([]);
});

it("leads rows with the measure and whichever of part or rule the group does not name", () => {
  expect(rowLocation(issues[0], score, "rule")).toEqual({ measure: "m.146", context: "Bar. Sax." });
  expect(rowLocation(issues[0], score, "part")).toEqual({ measure: "m.146", context: "rhythm/beam-boundary" });
});

it("titles repeated message text once and keeps one-off text on its row", () => {
  const titles = (group: IssueGroup | undefined) => group?.kinds.map((kind) => kind.title);
  const [churn, beams] = groupIssues(issues, all, "rule", score);
  expect(titles(beams)).toEqual(["rhythm/beam-boundary"]);
  expect(titles(churn)).toEqual(["spelling/accidental-churn"]);
  const mixed = [issues[0]!, { ...issues[2]!, finding: { ...issues[2]!.finding, message: "Different" } }];
  const [loose] = groupIssues(mixed, all, "rule", score)[0]!.kinds;
  expect(loose?.title).toBeUndefined();
  expect(loose?.issues.map((issue) => loose.detail(issue))).toEqual(["Different", "rhythm/beam-boundary"]);
  // A repeated message is still titled when a few findings word it differently.
  const [repeated, other] = groupIssues([...mixed, issues[0]!], all, "rule", score)[0]!.kinds;
  expect([repeated?.title, other?.title]).toEqual(["rhythm/beam-boundary", undefined]);
});

it("sub-groups by message ID and shows only the arguments that vary", () => {
  const transposition = (instrument: string, interval: string, measure: number): ScoreIssue => ({
    anchor: null,
    finding: {
      ruleId: "instrument/transposition",
      messageId: "unexpectedTransposition",
      data: { actual: "sounds as written", instrument, expected: interval },
      severity: "warning",
      message: `Part sounds as written, but ${instrument} normally ${interval}`,
      location: { selector: "/", measure: String(measure) },
    },
  });
  const findings = [
    transposition("clarinet", "sounds a major second lower", 1),
    transposition("horn", "sounds a perfect fifth lower", 2),
    { ...issues[0]!, finding: { ...issues[0]!.finding, ruleId: "instrument/transposition", message: "Unknown part" } },
  ];
  const templates = {
    "instrument/transposition": {
      unexpectedTransposition: "Part {{actual}}, but {{instrument}} normally {{expected}}",
    },
  };
  const [group] = groupIssues(findings, all, "rule", score, templates);
  const [kind, loose] = group!.kinds;
  expect(kind?.title).toBe("Part sounds as written, but ‹instrument› normally ‹expected›");
  expect(kind?.issues.map((issue) => kind.detail(issue))).toEqual([
    "clarinet · sounds a major second lower",
    "horn · sounds a perfect fifth lower",
  ]);
  expect(loose?.issues.map((issue) => loose.detail(issue))).toEqual(["Unknown part"]);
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

it("adds only the staff and voice detail a row does not already show", () => {
  const piano = {
    parts: [
      { id: "P1", name: "Piano", staves: 2 },
      { id: "P2", name: "Flute" },
    ],
  } as unknown as Score;
  const at = (partId: string, staff: number, voice: string) =>
    ({ anchor: null, finding: { location: { selector: "/", partId, staff, voice } } }) as unknown as ScoreIssue;
  expect(precisionLabel(at("P1", 2, "sequence-2"), piano)).toBe("Staff 2 · Voice 2");
  expect(precisionLabel(at("P1", 1, "sequence-1"), piano)).toBe("Staff 1");
  expect(precisionLabel(at("P2", 1, "sequence-1"), piano)).toBeUndefined();
});
