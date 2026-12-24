import { useState, type ComponentProps } from "react";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { TooltipPrimitives } from "@viritura/ui";
import { IssuesPanel } from "./IssuesPanel";
import { SEVERITIES } from "./issueGroups";
import type { Severity } from "./report";
import type { AnalysisState } from "./analysisSession";
import type { ScoreIssue } from "./anchors";
import { parseProjectConfig } from "./projectConfig";

afterEach(cleanup);

it("keeps rule level controls in the Lint rules tab, not on findings", () => {
  const finding = {
    ruleId: "rhythm/tie-pitch",
    severity: "warning" as const,
    message: "Tied pitches differ",
    location: { selector: "/", measure: "1" },
  };
  const changeLevel = vi.fn(async () => {});
  const reload = vi.fn();
  render(
    <Panel
      score={null}
      issues={[{ anchor: null, finding }]}
      onReveal={() => undefined}
      state={{
        kind: "report",
        revision: 1,
        wire: {},
        proposals: { kind: "unavailable" },
        report: {
          schemaVersion: 1,
          sourceFormat: "mnx",
          findings: [finding],
          coverage: [{ ruleId: finding.ruleId, status: "checked" }],
          limitations: [],
        },
      }}
      config={{
        state: { kind: "ready", config: parseProjectConfig('{"rules":{"pitch/range":"off"}}') },
        hasFolder: true,
        saving: false,
        changeLevel,
        reload,
      }}
    />,
    { wrapper: TooltipPrimitives.Provider },
  );
  fireEvent.click(screen.getByRole("tab", { name: "Lint rules" }));
  const rules = within(screen.getByRole("list", { name: "Lint rules" }));
  // A fully checked rule at its default level needs no explanation.
  expect(
    within(rules.getByText("rhythm/tie-pitch").closest("li")!).queryByRole("img", { name: "Set in scorelint.json" }),
  ).toBeNull();
  expect(
    within(rules.getByText("pitch/range").closest("li")!).getByRole("img", { name: "Set in scorelint.json" }),
  ).toBeTruthy();
  expect(rules.getByRole("combobox", { name: "Level for pitch/range" }).textContent).toBe("Off");
  fireEvent.click(screen.getByRole("button", { name: "Reload scorelint.json" }));
  expect(reload).toHaveBeenCalledOnce();
  fireEvent.click(screen.getByRole("tab", { name: /^Findings/ }));
  fireEvent.click(screen.getByRole("button", { name: /m\.1\b/ }));
  expect(screen.queryByRole("button", { name: "Disable rule" })).toBeNull();
  expect(screen.queryByRole("combobox", { name: /Level for/ })).toBeNull();
  // The row and group heading already say everything this finding has, so it has no details.
  expect(screen.queryByRole("region", { name: "Finding details" })).toBeNull();
  expect(changeLevel).not.toHaveBeenCalled();
});

/** Owns the severity filter as the workspace does; the Findings tab shows the count. */
function Panel(props: Omit<ComponentProps<typeof IssuesPanel>, "severities" | "onSeveritiesChange">) {
  const [severities, setSeverities] = useState<ReadonlySet<Severity>>(() => new Set(SEVERITIES));
  return <IssuesPanel {...props} severities={severities} onSeveritiesChange={setSeverities} />;
}

it("shows unplaced findings and their evidence without hiding coverage limitations", () => {
  const issue: ScoreIssue = {
    anchor: null,
    finding: {
      ruleId: "rhythm/strong-boundary",
      severity: "warning",
      location: { selector: "/part", partId: "Flute", measure: "12" },
      message: "The rest obscures a beat.",
      assumptions: ["The meter is grouped in two."],
      evidence: ["The rest spans the midpoint."],
    },
  };
  const onReveal = vi.fn(() => "This finding has no reliable position in the score.");
  render(
    <Panel
      score={null}
      issues={[issue]}
      onReveal={onReveal}
      state={{
        kind: "report",
        revision: 1,
        wire: {},
        proposals: { kind: "pending" },
        report: {
          schemaVersion: 1,
          sourceFormat: "mnx",
          findings: [issue.finding],
          coverage: [{ ruleId: "example/external", status: "notChecked", reasons: ["Native plug-in unavailable"] }],
          limitations: [],
        },
      }}
    />,
    { wrapper: TooltipPrimitives.Provider },
  );
  const coverage = screen.getByRole("button", { name: /^Coverage: 1 not checked$/ });
  expect(coverage.getAttribute("aria-expanded")).toBe("false");
  fireEvent.click(coverage);
  expect(screen.getByText("Preparing proposed fixes")).toBeTruthy();
  expect(screen.getByText(/Native plug-in unavailable/)).toBeTruthy();
  // The group's only message is shown once, under its header, and the row leads with its location.
  expect(screen.getAllByText("The rest obscures a beat.")).toHaveLength(1);
  fireEvent.click(screen.getByRole("button", { name: /m\.12\s*Flute$/ }));
  const details = within(screen.getByRole("region", { name: "Finding details" }));
  expect(details.getByText("The rest spans the midpoint.")).toBeTruthy();
  expect(details.getByText("The meter is grouped in two.")).toBeTruthy();
  expect(details.getByText(/no reliable position/)).toBeTruthy();
  // Severity, rule, part, measure and message are not repeated below the row.
  expect(screen.getAllByText("The rest obscures a beat.")).toHaveLength(1);
  expect(details.queryByText(/rhythm\/strong-boundary|Warning|Flute|Measure 12/)).toBeNull();
  expect(onReveal).toHaveBeenCalledWith(issue);
});

it("starts with rule groups collapsed and filters them by any set of severities", () => {
  const finding = (ruleId: string, severity: "error" | "info", measure: number) => ({
    anchor: null,
    finding: {
      ruleId,
      severity,
      message: `${ruleId} in ${measure}`,
      location: { selector: "/", measure: String(measure) },
    },
  });
  const issues: ScoreIssue[] = [
    finding("pitch/range", "error", 3),
    finding("pitch/range", "error", 4),
    finding("rhythm/beam-boundary", "info", 5),
  ];
  render(
    <Panel
      score={null}
      issues={issues}
      onReveal={() => undefined}
      state={{
        kind: "report",
        revision: 1,
        wire: {},
        proposals: { kind: "ready", set: { sha256: "digest", proposals: [] } },
        report: { schemaVersion: 1, sourceFormat: "mnx", findings: [], coverage: [], limitations: [] },
      }}
    />,
    { wrapper: TooltipPrimitives.Provider },
  );
  const errors = screen.getByRole("button", { name: /pitch\/range/ });
  expect(errors.getAttribute("aria-expanded")).toBe("false");
  expect(screen.queryByRole("button", { name: /m\.3\b/ })).toBeNull();
  fireEvent.click(errors);
  // Messages differ within the group, so each row keeps its own after the location.
  expect(screen.getByRole("button", { name: /m\.3\s*Score\s*pitch\/range in 3$/ })).toBeTruthy();

  const severity = screen.getByRole("button", { name: "Severity" });
  expect(severity.textContent).toBe("All severities");
  fireEvent.click(severity);
  expect((screen.getByLabelText("Warnings (0)") as HTMLInputElement).disabled).toBe(true);
  const findingsTab = screen.getByRole("tab", { name: /^Findings/ });
  expect(findingsTab.textContent).toBe("Findings3");
  fireEvent.click(screen.getByLabelText("Errors (2)"));
  expect(severity.textContent).toBe("Info");
  expect(findingsTab.textContent).toBe("Findings1/3");
  expect(screen.queryByRole("button", { name: /pitch\/range/ })).toBeNull();
  // The only remaining group opens on its own.
  expect(screen.getByRole("button", { name: /m\.5\b/ })).toBeTruthy();
});

it("keeps the selected finding open when proposals arrive and offers individual and combined previews", () => {
  const issues: ScoreIssue[] = [12, 14].map((measure) => {
    const finding = {
      ruleId: "rhythm/beam-boundary",
      severity: "warning" as const,
      location: { selector: `/parts/0/measures/${measure - 1}/beams/0`, partId: "Flute", measure: String(measure) },
      message: `Beam crosses the midpoint in ${measure}.`,
    };
    return {
      anchor: null,
      finding,
      proposal: { ...finding, id: `fix-${measure}`, description: "Break the beam", patch: [] },
    };
  });
  const proposals = issues.map((issue) => issue.proposal!);
  const onPreviewFixes = vi.fn();
  const pending: AnalysisState = {
    kind: "report",
    revision: 1,
    wire: {},
    proposals: { kind: "pending" },
    report: {
      schemaVersion: 1,
      sourceFormat: "mnx",
      findings: issues.map((issue) => issue.finding),
      coverage: [],
      limitations: [],
    },
  };
  const panel = (state: AnalysisState, visibleIssues: ScoreIssue[]) => (
    <Panel
      score={null}
      issues={visibleIssues}
      onReveal={() => undefined}
      onPreviewFixes={onPreviewFixes}
      state={state}
    />
  );
  const { rerender } = render(
    panel(
      pending,
      issues.map(({ finding, anchor }) => ({ finding, anchor })),
    ),
    { wrapper: TooltipPrimitives.Provider },
  );
  fireEvent.click(screen.getByRole("button", { name: /midpoint in 14/ }));
  expect(screen.queryByRole("button", { name: "Preview fix" })).toBeNull();
  rerender(panel({ ...pending, proposals: { kind: "ready", set: { sha256: "digest", proposals } } }, issues));
  fireEvent.click(screen.getByRole("button", { name: "Fix all 2 rhythm/beam-boundary" }));
  expect(onPreviewFixes).toHaveBeenLastCalledWith("Fix all 2 rhythm/beam-boundary", proposals);
  const details = within(screen.getByRole("region", { name: "Finding details" }));
  expect(details.queryByText("Beam crosses the midpoint in 14.")).toBeNull();
  fireEvent.click(details.getByRole("button", { name: "Preview fix" }));
  expect(onPreviewFixes).toHaveBeenLastCalledWith("Preview fix: rhythm/beam-boundary", [proposals[1]]);
});

it("opens the group of a finding chosen from its score marker and shows its details", () => {
  const issues: ScoreIssue[] = ["pitch/range", "rhythm/beam-boundary"].map((ruleId, index) => ({
    anchor: { measureIndex: index },
    finding: { ruleId, severity: "error", message: `${ruleId} here`, location: { selector: "/", measure: "7" } },
  }));
  const state: AnalysisState = {
    kind: "report",
    revision: 1,
    wire: {},
    proposals: { kind: "ready", set: { sha256: "digest", proposals: [] } },
    report: { schemaVersion: 1, sourceFormat: "mnx", findings: [], coverage: [], limitations: [] },
  };
  const props = { score: null, issues, state, onReveal: () => undefined };
  const { rerender } = render(<Panel {...props} />, { wrapper: TooltipPrimitives.Provider });
  expect(screen.queryByRole("region", { name: "Finding details" })).toBeNull();
  rerender(<Panel {...props} focus={{ finding: issues[1]!.finding }} />);
  expect(screen.getByRole("button", { name: /rhythm\/beam-boundary/ }).getAttribute("aria-expanded")).toBe("true");
  expect(screen.getByRole("button", { name: /m\.7/ }).getAttribute("aria-pressed")).toBe("true");
  expect(screen.getByRole("button", { name: /pitch\/range/ }).getAttribute("aria-expanded")).toBe("false");
});
it("offers the Lint rules tab without a project folder, listing reported rules read-only", () => {
  const finding = {
    ruleId: "pitch/range",
    severity: "warning" as const,
    message: "Out of range",
    location: { selector: "/" },
  };
  render(
    <Panel
      score={null}
      issues={[{ anchor: null, finding }]}
      onReveal={() => undefined}
      state={{
        kind: "report",
        revision: 1,
        wire: {},
        proposals: { kind: "ready", set: { sha256: "digest", proposals: [] } },
        report: {
          schemaVersion: 1,
          sourceFormat: "mnx",
          findings: [finding],
          coverage: [{ ruleId: "pitch/range", status: "checked" }],
          limitations: [],
        },
      }}
    />,
    { wrapper: TooltipPrimitives.Provider },
  );
  fireEvent.click(screen.getByRole("tab", { name: "Lint rules" }));
  const rules = within(screen.getByRole("list", { name: "Lint rules" }));
  expect(rules.getByText("pitch/range")).toBeTruthy();
  expect(rules.getByText("Default")).toBeTruthy();
  expect(screen.queryByRole("combobox")).toBeNull();
  expect(screen.queryByRole("button", { name: "Reload scorelint.json" })).toBeNull();
  expect(screen.getByText("Open the project folder to edit levels")).toBeTruthy();
});

it("explains rules from Scorelint's catalog: description, fixability, inherited level and part overrides", () => {
  const props: ComponentProps<typeof Panel> = {
    score: null,
    issues: [],
    onReveal: () => undefined,
    state: {
      kind: "report",
      revision: 1,
      wire: {},
      proposals: { kind: "unavailable" },
      report: { schemaVersion: 2, sourceFormat: "mnx", findings: [], coverage: [], limitations: [] },
      rules: [
        {
          id: "rhythm/beam-boundary",
          description: "Flags beams that cross a strong beat.",
          defaultLevel: "off",
          level: "info",
          levelSource: "preset",
          preset: "scorelint:default",
          fixable: true,
          partOverrides: [{ partId: "P3", level: "off" }],
        },
      ],
    },
    config: {
      state: { kind: "ready", config: parseProjectConfig(null) },
      hasFolder: true,
      saving: false,
      changeLevel: vi.fn(async () => {}),
      reload: vi.fn(),
    },
  };
  const { rerender } = render(<Panel {...props} />, { wrapper: TooltipPrimitives.Provider });
  fireEvent.click(screen.getByRole("tab", { name: "Lint rules" }));
  const rules = within(screen.getByRole("list", { name: "Lint rules" }));
  expect(rules.getByText("Flags beams that cross a strong beat.")).toBeTruthy();
  expect(rules.getByRole("img", { name: "Fixable" })).toBeTruthy();
  expect(rules.getByRole("combobox", { name: "Level for rhythm/beam-boundary" }).textContent).toBe("Info");
  expect(rules.queryByRole("img", { name: "Set in scorelint.json" })).toBeNull();
  expect(rules.getByText("1 part override")).toBeTruthy();
  expect(screen.getByText("No scorelint.json")).toBeTruthy();
  // A level change re-checks the score; the list keeps the catalog meanwhile.
  rerender(<Panel {...props} state={{ kind: "pending" }} />);
  expect(screen.getByText("Flags beams that cross a strong beat.")).toBeTruthy();
});

it("shows a row's severity only when it differs from its group's", () => {
  const issues: ScoreIssue[] = [
    ["error", 3],
    ["error", 4],
    ["warning", 5],
  ].map(([severity, measure]) => ({
    anchor: null,
    finding: {
      ruleId: "rhythm/strong-boundary",
      severity: severity as Severity,
      message: "Crosses a beat",
      location: { selector: "/", measure: String(measure) },
    },
  }));
  render(
    <Panel
      score={null}
      issues={issues}
      onReveal={() => undefined}
      state={{
        kind: "report",
        revision: 1,
        wire: {},
        proposals: { kind: "ready", set: { sha256: "digest", proposals: [] } },
        report: { schemaVersion: 1, sourceFormat: "mnx", findings: [], coverage: [], limitations: [] },
      }}
    />,
    { wrapper: TooltipPrimitives.Provider },
  );
  expect(within(screen.getByRole("button", { name: /rhythm\/strong-boundary/ })).getByLabelText("Error")).toBeTruthy();
  expect(within(screen.getByRole("button", { name: /m\.3\b/ })).queryByLabelText("Error")).toBeNull();
  expect(within(screen.getByRole("button", { name: /m\.5\b/ })).getByLabelText("Warning")).toBeTruthy();
});

it("offers to fix the findings inside the score selection", () => {
  const finding = {
    ruleId: "rhythm/strong-boundary",
    severity: "warning" as const,
    location: { selector: "/parts/0/measures/2" },
    message: "Note crosses beat 3.",
  };
  const proposal = { ...finding, id: "fix-3", description: "Split the note", patch: [] };
  const onPreviewFixes = vi.fn();
  const state: AnalysisState = {
    kind: "report",
    revision: 1,
    wire: {},
    proposals: { kind: "ready", set: { sha256: "digest", proposals: [proposal] } },
    report: { schemaVersion: 1, sourceFormat: "mnx", findings: [finding], coverage: [], limitations: [] },
  };
  const panel = (selectionFixes: ComponentProps<typeof IssuesPanel>["selectionFixes"]) => (
    <Panel
      score={null}
      issues={[{ anchor: null, finding, proposal }]}
      onReveal={() => undefined}
      onPreviewFixes={onPreviewFixes}
      selectionFixes={selectionFixes}
      state={state}
    />
  );
  const { rerender } = render(panel([]), { wrapper: TooltipPrimitives.Provider });
  expect(screen.queryByRole("region", { name: "Selection fixes" })).toBeNull();
  rerender(panel([proposal]));
  fireEvent.click(screen.getByRole("button", { name: "Fix 1 in selection" }));
  expect(onPreviewFixes).toHaveBeenCalledWith("Fix 1 in selection", [proposal]);
});
