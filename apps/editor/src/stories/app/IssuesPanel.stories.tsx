import { useState, type ComponentProps, type CSSProperties } from "react";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { Panel, TooltipPrimitives } from "@viritura/ui";
import { IssuesCount, IssuesPanel, type ScoreIssue } from "../../scorelint";

const finding = (measure: number, partId: string): ScoreIssue["finding"] => ({
  ruleId: "rhythm/strong-boundary",
  severity: "warning",
  message: "The rest obscures a strong beat.",
  location: { selector: `/parts/0/measures/${measure - 1}`, measure: String(measure), partId },
  assumptions: ["The meter is grouped in two."],
  evidence: ["The rest starts before the midpoint and continues across it."],
});

const fixable = (measure: number, partId: string): ScoreIssue => {
  const base = finding(measure, partId);
  return {
    anchor: { measureIndex: measure - 1 },
    finding: base,
    proposal: {
      ...base,
      id: `fix-${measure}-${partId}`,
      description: "Split the rest at the strong beat",
      patch: [{ op: "replace", path: `/parts/0/measures/${measure - 1}/sequences/0/content/0`, value: {} }],
    },
  };
};

const unfixable = (measure: number, partId: string): ScoreIssue => ({
  anchor: { measureIndex: measure - 1 },
  finding: {
    ruleId: "spelling/accidental-churn",
    severity: "error",
    message: "The same pitch is respelled within the bar.",
    location: { selector: `/parts/0/measures/${measure - 1}`, measure: String(measure), partId },
    evidence: ["Db5 is followed by C#5 in the same voice."],
  },
});

const issues = [
  fixable(12, "Clarinet"),
  fixable(14, "Clarinet"),
  fixable(3, "Horn"),
  unfixable(7, "Violin I"),
  { ...unfixable(9, "Viola"), finding: { ...unfixable(9, "Viola").finding, severity: "info" as const } },
];

const reportState: ComponentProps<typeof IssuesPanel>["state"] = {
  kind: "report",
  revision: 1,
  wire: {},
  proposals: { kind: "ready", set: { sha256: "", proposals: issues.flatMap((issue) => issue.proposal ?? []) } },
  report: {
    schemaVersion: 1,
    sourceFormat: "mnx",
    findings: issues.map((issue) => issue.finding),
    coverage: [
      { ruleId: "rhythm/strong-boundary", status: "checked" },
      { ruleId: "rhythm/beam-boundary", status: "partial", reasons: ["One passage has unsupported notation."] },
      {
        ruleId: "orchestral/range",
        status: "partial",
        reasons: ["P10: no instrument range is available", "P11: no instrument range is available"],
      },
      { ruleId: "example/external", status: "notChecked", reasons: ["External plug-ins are not available."] },
      { ruleId: "instrument/transposed-key", status: "notChecked", reasons: ["No applicable material was available"] },
      { ruleId: "style/house", status: "disabled" },
    ],
    limitations: [{ message: "Instrument identity is unknown", partId: "P25" }],
  },
};

type PreviewProps = Omit<ComponentProps<typeof IssuesPanel>, "severities" | "onSeveritiesChange"> & {
  docked: "bottom" | "right";
};

const SEVERITIES = new Set(["error", "warning", "info"] as const);
const FRAME: Record<PreviewProps["docked"], CSSProperties> = {
  bottom: { width: "min(100%, 900px)", height: 340 },
  right: { width: 380, height: 640, position: "relative" },
};

/** Docks the panel as the editor does, with the severity filter and header count wired together. */
function IssuesPreview({ docked, ...props }: PreviewProps) {
  const [severities, setSeverities] = useState<ReadonlySet<ScoreIssue["finding"]["severity"]>>(SEVERITIES);
  return (
    <TooltipPrimitives.Provider>
      <div style={FRAME[docked]}>
        <Panel
          side={docked}
          width={docked === "bottom" ? 900 : 380}
          title="Issues"
          actions={props.state.kind === "report" && <IssuesCount issues={props.issues} severities={severities} />}
        >
          <IssuesPanel {...props} severities={severities} onSeveritiesChange={setSeverities} />
        </Panel>
      </div>
    </TooltipPrimitives.Provider>
  );
}

const meta: Meta<typeof IssuesPreview> = {
  component: IssuesPreview,
  title: "App/Issues Panel",
  args: {
    docked: "bottom",
    score: null,
    issues,
    onReveal: () => "The score canvas is not shown in this preview.",
    onPreviewFixes: () => undefined,
    state: reportState,
  },
};

export default meta;
type Story = StoryObj<typeof meta>;

export const Findings: Story = {};
export const DockedSide: Story = { args: { docked: "right" } };
export const PreparingFixes: Story = {
  args: {
    issues: issues.map(({ proposal: _proposal, ...issue }) => issue),
    state: reportState.kind === "report" ? { ...reportState, proposals: { kind: "pending" } } : reportState,
  },
};
export const Checking: Story = { args: { state: { kind: "pending" }, issues: [] } };

const manyIssues = Array.from({ length: 3000 }, (_, index) =>
  index % 3 === 0 ? unfixable(index + 1, `Part ${index % 40}`) : fixable(index + 1, `Part ${index % 40}`),
);
/** Thousands of findings: only the rows near the viewport are mounted. */
export const ManyFindings: Story = {
  args: {
    docked: "right",
    issues: manyIssues,
    state:
      reportState.kind === "report"
        ? {
            ...reportState,
            proposals: {
              kind: "ready",
              set: { sha256: "", proposals: manyIssues.flatMap((issue) => issue.proposal ?? []) },
            },
            report: { ...reportState.report, findings: manyIssues.map((issue) => issue.finding) },
          }
        : reportState,
  },
};
