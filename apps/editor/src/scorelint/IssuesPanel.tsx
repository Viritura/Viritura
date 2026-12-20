import { useMemo, useState } from "react";
import type { ReactNode } from "react";
import { Button, Collapsible, FormInput, IconButton, ListRow, PanelScrollArea, Select } from "@viritura/ui";
import { ChevronsDownUp, ChevronsUpDown, SquareDashedMousePointer, Wrench } from "lucide-react";
import type { Score } from "@viritura/core";
import type { MeasureRange } from "../store/selectionUtils";
import type { ScoreIssue } from "./anchors";
import type { AnalysisState, ProposalState } from "./analysisSession";
import { CoverageSummary } from "./CoverageSummary";
import { FindingDetail, type PreviewFixes } from "./FindingDetail";
import {
  SEVERITY_ORDER,
  compactLocation,
  groupIssues,
  type GroupBy,
  type IssueGroup,
  type SeverityFilter,
} from "./issueGroups";
import { SeverityIcon } from "./SeverityIcon";
import styles from "./IssuesPanel.module.css";

interface IssuesPanelProps {
  state: AnalysisState;
  score: Score | null;
  scope: MeasureRange | null;
  issues: readonly ScoreIssue[];
  onReveal: (issue: ScoreIssue) => string | undefined;
  onPreviewFixes?: PreviewFixes;
}

const GROUP_OPTIONS = [
  { value: "rule", label: "Group: Rule" },
  { value: "part", label: "Group: Part" },
  { value: "severity", label: "Group: Severity" },
];

function ProposalStatus({ proposals }: { proposals: ProposalState }) {
  switch (proposals.kind) {
    case "pending":
      return <span role="status">Preparing proposed fixes</span>;
    case "unavailable":
      return <span>This Scorelint version does not propose fixes.</span>;
    case "error":
      return <span role="alert">Scorelint could not propose fixes: {proposals.message}</span>;
    case "ready":
      return null;
  }
}

export function IssuesToolbar({
  children,
  count,
  open,
  onToggle,
}: {
  children: ReactNode;
  count?: number;
  open: boolean;
  onToggle: () => void;
}) {
  return (
    <div className={styles.toolbar}>
      {children}
      <Button size="sm" aria-pressed={open} onClick={onToggle}>
        Issues{count === undefined ? "" : ` (${count})`}
      </Button>
    </div>
  );
}

function severityOptions(issues: readonly ScoreIssue[]) {
  const count = (severity: string) => issues.filter((issue) => issue.finding.severity === severity).length;
  return [
    { value: "all", label: `All severities (${issues.length})`, triggerLabel: `All (${issues.length})` },
    { value: "error", label: `Errors (${count("error")})` },
    { value: "warning", label: `Warnings (${count("warning")})` },
    { value: "info", label: `Info (${count("info")})` },
  ];
}

interface GroupProps {
  group: IssueGroup;
  groupBy: GroupBy;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  fixes: NonNullable<ScoreIssue["proposal"]>[];
  score: Score | null;
  active?: { issue: ScoreIssue; navigation?: string };
  onSelect: (issue: ScoreIssue) => void;
  onPreviewFixes?: PreviewFixes;
}

function IssueGroupSection({
  group,
  groupBy,
  open,
  onOpenChange,
  fixes,
  score,
  active,
  onSelect,
  onPreviewFixes,
}: GroupProps) {
  const fixAllTitle = `Fix all ${fixes.length} ${group.ruleId}`;
  return (
    <Collapsible
      className={styles.group}
      title={group.title}
      icon={<SeverityIcon severity={group.severity} />}
      open={open}
      onOpenChange={onOpenChange}
      actions={
        <>
          <span className={styles.count}>{group.issues.length}</span>
          {onPreviewFixes && group.ruleId && fixes.length > 1 && (
            <Button
              size="xs"
              variant="ghost"
              className={styles.fixAll}
              ariaLabel={fixAllTitle}
              onClick={() => onPreviewFixes(fixAllTitle, fixes)}
            >
              <Wrench size={12} aria-hidden="true" />
              Fix all ({fixes.length})
            </Button>
          )}
        </>
      }
    >
      <ul className={styles.rows}>
        {group.issues.map((issue, index) => {
          const selected = active?.issue === issue;
          return (
            <li key={index}>
              <ListRow
                density="compact"
                className={styles.row}
                selected={selected}
                aria-pressed={selected}
                leading={<SeverityIcon severity={issue.finding.severity} size={12} />}
                trailing={
                  <>
                    <span className={styles.location}>{compactLocation(issue, score, groupBy)}</span>
                    {issue.proposal && (
                      <Wrench className={styles.fixMark} size={12} role="img" aria-label="Fix available" />
                    )}
                  </>
                }
                onClick={() => onSelect(issue)}
              >
                {issue.finding.message}
              </ListRow>
              {selected && (
                <FindingDetail
                  issue={issue}
                  score={score}
                  navigation={active.navigation}
                  onPreviewFixes={onPreviewFixes}
                />
              )}
            </li>
          );
        })}
      </ul>
    </Collapsible>
  );
}

export function IssuesPanel({ state, score, scope, issues, onReveal, onPreviewFixes }: IssuesPanelProps) {
  const [measure, setMeasure] = useState("");
  const [severity, setSeverity] = useState<SeverityFilter>("all");
  const [groupBy, setGroupBy] = useState<GroupBy>("rule");
  const [selectionOnly, setSelectionOnly] = useState(false);
  const [collapsed, setCollapsed] = useState<ReadonlySet<string>>(() => new Set());
  const [selected, setSelected] = useState<{ issue: ScoreIssue; navigation?: string }>();
  const groups = useMemo(
    () => groupIssues(issues, { severity, measure, selectionOnly }, groupBy, score, scope),
    [issues, severity, measure, selectionOnly, groupBy, score, scope],
  );
  const fixesByRule = useMemo(() => {
    const fixable = issues.flatMap(({ proposal }) => (proposal ? [proposal] : []));
    return Map.groupBy(fixable, (proposal) => proposal.ruleId);
  }, [issues]);
  if (state.kind === "idle") return <p className={styles.message}>Open a score to check it for issues.</p>;
  if (state.kind === "pending")
    return (
      <p className={styles.message} role="status">
        Checking the current score…
      </p>
    );
  if (state.kind === "error")
    return (
      <p className={styles.message} role="alert">
        Scorelint could not check this score: {state.message}
      </p>
    );
  const active = selected && issues.includes(selected.issue) ? selected : undefined;
  const groupId = (group: IssueGroup) => `${groupBy}:${group.key}`;
  const anyOpen = groups.some((group) => !collapsed.has(groupId(group)));
  const worst = issues.toSorted(
    (left, right) => SEVERITY_ORDER[left.finding.severity] - SEVERITY_ORDER[right.finding.severity],
  )[0]?.finding.severity;

  return (
    <div className={styles.panel}>
      <div className={styles.filters} role="toolbar" aria-label="Issue filters">
        <Select
          fullWidth={false}
          className={styles.select}
          value={severity}
          onValueChange={(value) => setSeverity(value as SeverityFilter)}
          options={severityOptions(issues)}
        />
        <Select
          fullWidth={false}
          className={styles.select}
          value={groupBy}
          onValueChange={(value) => setGroupBy(value as GroupBy)}
          options={GROUP_OPTIONS}
        />
        <FormInput
          className={styles.measure}
          aria-label="Measure"
          inputMode="numeric"
          placeholder="Measure"
          value={measure}
          onChange={(event) => setMeasure(event.target.value)}
        />
        <Button size="sm" variant="ghost" active={selectionOnly} onClick={() => setSelectionOnly(!selectionOnly)}>
          <SquareDashedMousePointer size={14} aria-hidden="true" />
          In selection
        </Button>
        <IconButton
          size="sm"
          className={styles.toggleAll}
          disabled={!groups.length}
          tooltip={anyOpen ? "Collapse all groups" : "Expand all groups"}
          onClick={() => setCollapsed(anyOpen ? new Set(groups.map(groupId)) : new Set())}
        >
          {anyOpen ? <ChevronsDownUp size={14} /> : <ChevronsUpDown size={14} />}
        </IconButton>
      </div>
      <div className={styles.summary}>
        <span className={styles.total}>
          {worst && <SeverityIcon severity={worst} size={12} />}
          <span role="status">
            {issues.length} {issues.length === 1 ? "finding" : "findings"}
          </span>
        </span>
        <span className={styles.proposals}>
          <ProposalStatus proposals={state.proposals} />
        </span>
      </div>
      <CoverageSummary report={state.report} />
      <PanelScrollArea className={styles.list} aria-label="Findings">
        {!issues.length && (
          <p className={styles.message}>
            No findings from the checks that ran. Check coverage for what was not checked.
          </p>
        )}
        {issues.length > 0 && !groups.length && <p className={styles.message}>No findings match these filters.</p>}
        {groups.map((group) => {
          const id = groupId(group);
          return (
            <IssueGroupSection
              key={id}
              group={group}
              groupBy={groupBy}
              open={!collapsed.has(id)}
              onOpenChange={(open) => {
                const next = new Set(collapsed);
                if (open) next.delete(id);
                else next.add(id);
                setCollapsed(next);
              }}
              fixes={group.ruleId ? (fixesByRule.get(group.ruleId) ?? []) : []}
              score={score}
              active={active}
              onSelect={(issue) => setSelected({ issue, navigation: onReveal(issue) })}
              onPreviewFixes={onPreviewFixes}
            />
          );
        })}
      </PanelScrollArea>
    </div>
  );
}
