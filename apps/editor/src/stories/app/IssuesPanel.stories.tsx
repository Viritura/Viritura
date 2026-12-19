import type { Meta, StoryObj } from "@storybook/react-vite";
import { Panel, TooltipPrimitives } from "@viritura/ui";
import { IssuesPanel, type ScoreIssue } from "../../scorelint";

const issue: ScoreIssue = {
  anchor: { measureIndex: 11 },
  finding: {
    ruleId: "rhythm/strong-boundary",
    severity: "warning",
    message: "The rest obscures a strong beat.",
    location: { selector: "/global/measures/11", measure: "12", partId: "Clarinet" },
    assumptions: ["The meter is grouped in two."],
    evidence: ["The rest starts before the midpoint and continues across it."],
  },
};

const meta: Meta<typeof IssuesPanel> = {
  component: IssuesPanel,
  title: "App/Issues Panel",
  args: {
    score: null,
    scope: null,
    issues: [issue],
    onReveal: () => "The score canvas is not shown in this preview.",
    state: {
      kind: "report",
      revision: 1,
      wire: {},
      report: {
        schemaVersion: 1,
        sourceFormat: "mnx",
        findings: [issue.finding],
        coverage: [
          { ruleId: "rhythm/strong-boundary", status: "checked" },
          { ruleId: "rhythm/beam-boundary", status: "partial", reasons: ["One passage has unsupported notation."] },
          { ruleId: "example/external", status: "notChecked", reasons: ["External plug-ins are not available."] },
        ],
        limitations: [],
      },
    },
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
export const Checking: Story = { args: { state: { kind: "pending" }, issues: [] } };
