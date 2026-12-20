import type { ComponentProps } from "react";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { Panel, TooltipPrimitives } from "@viritura/ui";
import { IssuesPanel, type ScoreIssue } from "../../scorelint";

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

const issues = [fixable(12, "Clarinet"), fixable(14, "Clarinet"), fixable(3, "Horn")];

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
      { ruleId: "example/external", status: "notChecked", reasons: ["External plug-ins are not available."] },
    ],
    limitations: [],
  },
};

const meta: Meta<typeof IssuesPanel> = {
  component: IssuesPanel,
  title: "App/Issues Panel",
  args: {
    score: null,
    scope: null,
    issues,
    onReveal: () => "The score canvas is not shown in this preview.",
    onPreviewFixes: () => undefined,
    state: reportState,
  },
  decorators: [
    (Story) => (
      <TooltipPrimitives.Provider>
        <div style={{ width: "min(100%, 900px)", height: 340 }}>
          <Panel side="bottom" width={900} title="Issues">
            <Story />
          </Panel>
        </div>
      </TooltipPrimitives.Provider>
    ),
  ],
};

export default meta;
type Story = StoryObj<typeof meta>;

export const Findings: Story = {};
export const PreparingFixes: Story = {
  args: {
    issues: issues.map(({ proposal: _proposal, ...issue }) => issue),
    state: reportState.kind === "report" ? { ...reportState, proposals: { kind: "pending" } } : reportState,
  },
};
export const Checking: Story = { args: { state: { kind: "pending" }, issues: [] } };
