import { useCallback, useMemo, useState } from "react";
import type { ReactNode } from "react";
import {
  Button,
  ButtonGroup,
  IconButton,
  ListRow,
  MultiSelectPopover,
  VirtualList,
  type ButtonGroupOption,
} from "@viritura/ui";
import { ChevronRight, ChevronsDownUp, ChevronsUpDown, Wrench } from "lucide-react";
import type { Score } from "@viritura/core";
import type { ScoreIssue } from "./anchors";
import type { AnalysisState, ProposalState } from "./analysisSession";
import { CoverageSummary } from "./CoverageSummary";
import { FindingDetail, type PreviewFixes } from "./FindingDetail";
import {
  SEVERITIES,
  SEVERITY_ORDER,
  groupIssues,
  rowLocation,
  scorePartLabel,
  type GroupBy,
  type IssueGroup,
} from "./issueGroups";
import type { Severity } from "./report";
import { SeverityIcon } from "./SeverityIcon";
import styles from "./IssuesPanel.module.css";

interface IssuesPanelProps {
  state: AnalysisState;
  score: Score | null;
  issues: readonly ScoreIssue[];
  /** Severities shown. Owned by the workspace so the header count and filter agree across re-checks. */
  severities: ReadonlySet<Severity>;
  onSeveritiesChange: (severities: ReadonlySet<Severity>) => void;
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
      return (
        <p className={styles.proposals} role="status">
          Preparing proposed fixes
        </p>
      );
    case "error":
      return (
        <p className={styles.proposals} role="alert">
          Scorelint could not propose fixes: {proposals.message}
        </p>
      );
    case "unavailable":
    case "ready":
      return null;
  }
}

/** Finding count for the panel header: the worst shown severity and "N findings" or "N of M". */
export function IssuesCount({
  issues,
  severities,
}: {
  issues: readonly ScoreIssue[];
  severities: ReadonlySet<Severity>;
}) {
  const shown = issues.filter((issue) => severities.has(issue.finding.severity));
  const worst = shown.reduce<Severity | undefined>(
    (current, { finding }) =>
      current === undefined || SEVERITY_ORDER[finding.severity] < SEVERITY_ORDER[current] ? finding.severity : current,
    undefined,
  );
  return (
    <span className={styles.headerCount} role="status">
      {worst && <SeverityIcon severity={worst} size={12} />}
      {shown.length === issues.length
        ? `${issues.length} ${issues.length === 1 ? "finding" : "findings"}`
        : `${shown.length} of ${issues.length}`}
    </span>
  );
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

function severityGroups(issues: readonly ScoreIssue[]) {
  const options = SEVERITIES.map((severity) => {
    const count = issues.filter((issue) => issue.finding.severity === severity).length;
    return { value: severity, label: `${SEVERITY_TITLE[severity]} (${count})`, disabled: count === 0 };
  });
  return [{ label: "Show findings", options }];
}

/** Names the selected severities, ignoring ones with no findings so "All" means everything shown. */
function severitySummary(severities: ReadonlySet<Severity>, issues: readonly ScoreIssue[]): string {
  const present = SEVERITIES.filter((severity) => issues.some((issue) => issue.finding.severity === severity));
  const chosen = present.filter((severity) => severities.has(severity));
  if (chosen.length === present.length) return "All severities";
  if (chosen.length === 0) return "No severities";
  return chosen.map((severity) => SEVERITY_TITLE[severity]).join(", ");
}

interface SelectedFinding {
  finding: ScoreIssue["finding"];
  navigation?: string;
}

type Row =
  | { kind: "group"; id: string; group: IssueGroup; open: boolean }
  | { kind: "issue"; id: string; issue: ScoreIssue; sharedMessage: boolean };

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
    <div>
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
      {open && group.sharedMessage && <p className={styles.groupMessage}>{group.sharedMessage}</p>}
    </div>
  );
}

export function IssuesPanel({
  state,
  score,
  issues,
  severities,
  onSeveritiesChange,
  onReveal,
  onPreviewFixes,
}: IssuesPanelProps) {
  const [groupBy, setGroupBy] = useState<GroupBy>("rule");
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(() => new Set());
  const [selected, setSelected] = useState<SelectedFinding>();
  const groups = useMemo(() => groupIssues(issues, severities, groupBy, score), [issues, severities, groupBy, score]);
  const shown = groups.reduce((total, group) => total + group.issues.length, 0);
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
        return [
          header,
          ...group.issues.map((issue, index): Row => ({
            kind: "issue",
            id: `${id}:${index}`,
            issue,
            sharedMessage: issue.finding.message === group.sharedMessage,
          })),
        ];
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
    const { measure, context } = rowLocation(issue, score, groupBy);
    return (
      <>
        <ListRow
          density="compact"
          className={styles.row}
          selected={isSelected}
          aria-pressed={isSelected}
          leading={<SeverityIcon severity={issue.finding.severity} size={12} />}
          trailing={
            issue.proposal && <Wrench className={styles.fixMark} size={12} role="img" aria-label="Fix available" />
          }
          onClick={() => setSelected({ finding: issue.finding, navigation: onReveal(issue) })}
        >
          <span className={styles.rowText}>
            {measure && <span className={styles.rowMeasure}>{measure}</span>}
            <span className={styles.rowContext}>{context}</span>
            {!row.sharedMessage && <span className={styles.rowMessage}>{issue.finding.message}</span>}
          </span>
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
        <div className={styles.severityFilter}>
          <MultiSelectPopover
            ariaLabel="Severity"
            value={[...severities]}
            summary={severitySummary(severities, issues)}
            groups={severityGroups(issues)}
            onValueChange={(value) => onSeveritiesChange(new Set(value as Severity[]))}
          />
        </div>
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
      <ProposalStatus proposals={state.proposals} />
      {issues.length === 0 ? (
        <p className={styles.message}>No findings from the checks that ran. Check coverage for what was not checked.</p>
      ) : shown === 0 ? (
        <p className={styles.message}>No findings match the selected severities.</p>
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
      <CoverageSummary report={state.report} partLabel={partLabel} />
    </div>
  );
}
