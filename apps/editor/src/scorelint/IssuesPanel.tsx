import { useCallback, useMemo, useState } from "react";
import type { ReactNode } from "react";
import { Button, ButtonGroup, IconButton, ListRow, VirtualList, type ButtonGroupOption } from "@viritura/ui";
import { ChevronRight, ChevronsDownUp, ChevronsUpDown, Wrench } from "lucide-react";
import type { Score } from "@viritura/core";
import type { ScoreIssue } from "./anchors";
import type { AnalysisState, ProposalState } from "./analysisSession";
import { CoverageSummary } from "./CoverageSummary";
import { FindingDetail, type PreviewFixes } from "./FindingDetail";
import {
  SEVERITY_ORDER,
  compactLocation,
  groupIssues,
  scorePartLabel,
  type GroupBy,
  type IssueGroup,
  type SeverityFilter,
} from "./issueGroups";
import { SeverityIcon } from "./SeverityIcon";
import styles from "./IssuesPanel.module.css";

interface IssuesPanelProps {
  state: AnalysisState;
  score: Score | null;
  issues: readonly ScoreIssue[];
  onReveal: (issue: ScoreIssue) => string | undefined;
  onPreviewFixes?: PreviewFixes;
}

const GROUP_OPTIONS: ButtonGroupOption<GroupBy>[] = [
  { value: "rule", label: "Rule", tooltip: "Group by rule" },
  { value: "part", label: "Part", tooltip: "Group by part" },
];

const SEVERITY_TITLE = { error: "Errors", warning: "Warnings", info: "Info" } as const;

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

function severityOptions(issues: readonly ScoreIssue[]): ButtonGroupOption<SeverityFilter>[] {
  const present = (["error", "warning", "info"] as const).flatMap((severity) => {
    const count = issues.filter((issue) => issue.finding.severity === severity).length;
    if (!count) return [];
    return [
      {
        value: severity,
        tooltip: `${SEVERITY_TITLE[severity]} (${count})`,
        label: (
          <span className={styles.segment}>
            <SeverityIcon severity={severity} size={12} />
            {count}
          </span>
        ),
      },
    ];
  });
  return [{ value: "all", label: `All ${issues.length}`, tooltip: `All findings (${issues.length})` }, ...present];
}

interface SelectedFinding {
  finding: ScoreIssue["finding"];
  navigation?: string;
}

type Row =
  { kind: "group"; id: string; group: IssueGroup; open: boolean } | { kind: "issue"; id: string; issue: ScoreIssue };

const ROW_ESTIMATE = { group: 32, issue: 28, detail: 180 } as const;
const rowKey = (row: Row) => row.id;

function GroupHeader({
  group,
  open,
  onToggle,
  fixes,
  onPreviewFixes,
}: {
  group: IssueGroup;
  open: boolean;
  onToggle: () => void;
  fixes: readonly NonNullable<ScoreIssue["proposal"]>[];
  onPreviewFixes?: PreviewFixes;
}) {
  const fixAllTitle = `Fix all ${fixes.length} ${group.ruleId}`;
  return (
    <div className={styles.groupHeader}>
      <ListRow
        density="compact"
        className={styles.groupToggle}
        aria-expanded={open}
        leading={
          <>
            <ChevronRight className={styles.chevron} data-open={open || undefined} size={14} aria-hidden="true" />
            <SeverityIcon severity={group.severity} />
          </>
        }
        trailing={<span className={styles.count}>{group.issues.length}</span>}
        onClick={onToggle}
      >
        {group.title}
      </ListRow>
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
    </div>
  );
}

export function IssuesPanel({ state, score, issues, onReveal, onPreviewFixes }: IssuesPanelProps) {
  const [severityChoice, setSeverity] = useState<SeverityFilter>("all");
  const [groupBy, setGroupBy] = useState<GroupBy>("rule");
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(() => new Set());
  const [selected, setSelected] = useState<SelectedFinding>();
  // A severity whose findings were all fixed has no segment left, so fall back to All.
  const severity =
    severityChoice === "all" || issues.some((issue) => issue.finding.severity === severityChoice)
      ? severityChoice
      : "all";
  const groups = useMemo(() => groupIssues(issues, severity, groupBy, score), [issues, severity, groupBy, score]);
  const fixesByRule = useMemo(() => {
    const fixable = issues.flatMap(({ proposal }) => (proposal ? [proposal] : []));
    return Map.groupBy(fixable, (proposal) => proposal.ruleId);
  }, [issues]);
  const groupId = useCallback((group: IssueGroup) => `${groupBy}:${group.key}`, [groupBy]);
  // Groups start collapsed; a lone group opens because collapsing it only adds a click.
  const isOpen = useCallback(
    (group: IssueGroup) => groups.length === 1 || expanded.has(groupId(group)),
    [groups.length, expanded, groupId],
  );
  const rows = useMemo(
    () =>
      groups.flatMap((group): Row[] => {
        const id = groupId(group);
        const open = isOpen(group);
        const header: Row = { kind: "group", id, group, open };
        if (!open) return [header];
        return [header, ...group.issues.map((issue, index): Row => ({ kind: "issue", id: `${id}:${index}`, issue }))];
      }),
    [groups, groupId, isOpen],
  );
  const partLabel = useMemo(() => scorePartLabel(score), [score]);
  const estimateSize = useCallback(
    (row: Row) =>
      row.kind === "group"
        ? ROW_ESTIMATE.group
        : row.issue.finding === selected?.finding
          ? ROW_ESTIMATE.detail
          : ROW_ESTIMATE.issue,
    [selected],
  );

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
  const anyOpen = groups.some(isOpen);
  const worst = issues.toSorted(
    (left, right) => SEVERITY_ORDER[left.finding.severity] - SEVERITY_ORDER[right.finding.severity],
  )[0]?.finding.severity;

  const toggleGroup = (id: string, open: boolean) => {
    const next = new Set(expanded);
    if (open) next.delete(id);
    else next.add(id);
    setExpanded(next);
  };

  const renderRow = (row: Row) => {
    if (row.kind === "group") {
      return (
        <GroupHeader
          group={row.group}
          open={row.open}
          onToggle={() => toggleGroup(row.id, row.open)}
          fixes={row.group.ruleId ? (fixesByRule.get(row.group.ruleId) ?? []) : []}
          onPreviewFixes={onPreviewFixes}
        />
      );
    }
    const { issue } = row;
    const isSelected = selected?.finding === issue.finding;
    return (
      <>
        <ListRow
          density="compact"
          className={styles.row}
          selected={isSelected}
          aria-pressed={isSelected}
          leading={<SeverityIcon severity={issue.finding.severity} size={12} />}
          trailing={
            <>
              <span className={styles.location}>{compactLocation(issue, score, groupBy)}</span>
              {issue.proposal && <Wrench className={styles.fixMark} size={12} role="img" aria-label="Fix available" />}
            </>
          }
          onClick={() => setSelected({ finding: issue.finding, navigation: onReveal(issue) })}
        >
          {issue.finding.message}
        </ListRow>
        {isSelected && (
          <FindingDetail issue={issue} score={score} navigation={selected.navigation} onPreviewFixes={onPreviewFixes} />
        )}
      </>
    );
  };

  return (
    <div className={styles.panel}>
      <div className={styles.filters} role="toolbar" aria-label="Issue filters">
        <ButtonGroup
          ariaLabel="Severity"
          className={styles.severityFilter}
          value={severity}
          onChange={setSeverity}
          options={severityOptions(issues)}
        />
        <ButtonGroup ariaLabel="Group by" value={groupBy} onChange={setGroupBy} options={GROUP_OPTIONS} />
        <IconButton
          size="sm"
          className={styles.toggleAll}
          disabled={!groups.length}
          tooltip={anyOpen ? "Collapse all groups" : "Expand all groups"}
          onClick={() => setExpanded(anyOpen ? new Set() : new Set(groups.map(groupId)))}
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
      <CoverageSummary report={state.report} partLabel={partLabel} />
      {issues.length === 0 ? (
        <p className={styles.message}>No findings from the checks that ran. Check coverage for what was not checked.</p>
      ) : (
        <VirtualList
          className={styles.list}
          aria-label="Findings"
          items={rows}
          getKey={rowKey}
          estimateSize={estimateSize}
          renderItem={renderRow}
        />
      )}
    </div>
  );
}
