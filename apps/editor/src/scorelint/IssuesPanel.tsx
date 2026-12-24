import { useCallback, useMemo, useState } from "react";
import {
  Badge,
  Button,
  ButtonGroup,
  IconButton,
  ListRow,
  MultiSelectPopover,
  Select,
  type SelectOption,
  Tabs,
  type TabDef,
  VirtualList,
  type ButtonGroupOption,
} from "@viritura/ui";
import {
  ChevronRight,
  ChevronsDownUp,
  ChevronsUpDown,
  CircleCheck,
  Eye,
  EyeOff,
  ListChecks,
  SlidersHorizontal,
  Wrench,
} from "lucide-react";
import type { Score } from "@viritura/core";
import type { FocusedIssue, ScoreIssue } from "./anchors";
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
import type { FixProposal } from "./proposals";
import type { Severity } from "./report";
import { RulesPanel } from "./RulesPanel";
import { selectionFixTitle } from "./selectionFixes";
import { SCORE_HIGHLIGHT_OPTIONS, isScoreHighlight, type ScoreHighlight } from "./scoreHighlight";
import { SeverityIcon } from "./SeverityIcon";
import type { ProjectConfigControls } from "./useProjectConfig";
import styles from "./IssuesPanel.module.css";

interface IssuesPanelProps {
  state: AnalysisState;
  score: Score | null;
  issues: readonly ScoreIssue[];
  /** Severities shown. Owned by the workspace so the header count and filter agree across re-checks. */
  severities: ReadonlySet<Severity>;
  onSeveritiesChange: (severities: ReadonlySet<Severity>) => void;
  /** Least severe finding highlighted in the score, applied on top of `severities`. */
  highlight?: ScoreHighlight;
  onHighlightChange?: (highlight: ScoreHighlight) => void;
  /** A finding chosen from its score marker: selected, expanded and scrolled into view. */
  focus?: FocusedIssue;
  onReveal: (issue: ScoreIssue) => string | undefined;
  onPreviewFixes?: PreviewFixes;
  config?: ProjectConfigControls;
  /** Proposed fixes for the findings inside the current score selection. */
  selectionFixes?: readonly FixProposal[];
}

type IssuesView = "findings" | "rules";
const FINDINGS_TAB: TabDef = { id: "findings", label: "Findings", icon: <ListChecks size={13} /> };
const RULES_TAB: TabDef = { id: "rules", label: "Lint rules", icon: <SlidersHorizontal size={13} /> };

const GROUP_OPTIONS: ButtonGroupOption<GroupBy>[] = [
  { value: "rule", label: "Rule", tooltip: "Group by rule" },
  { value: "part", label: "Part", tooltip: "Group by part" },
];

const SEVERITY_TITLE = { error: "Errors", warning: "Warnings", info: "Info" } as const;

const HIGHLIGHT_OPTIONS: readonly SelectOption[] = SCORE_HIGHLIGHT_OPTIONS.map(({ value, label }) => ({
  value,
  label,
  triggerLabel: value === "off" ? <EyeOff size={14} aria-hidden="true" /> : <Eye size={14} aria-hidden="true" />,
}));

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

function worstSeverity(issues: readonly ScoreIssue[]): Severity | undefined {
  return issues.reduce<Severity | undefined>(
    (current, { finding }) =>
      current === undefined || SEVERITY_ORDER[finding.severity] < SEVERITY_ORDER[current] ? finding.severity : current,
    undefined,
  );
}

/** Findings tab badge: the shown count, or "shown/total" when filtered. */
function FindingsBadge({ issues, severities }: { issues: readonly ScoreIssue[]; severities: ReadonlySet<Severity> }) {
  const shown = issues.filter((issue) => severities.has(issue.finding.severity));
  const filtered = shown.length !== issues.length;
  return (
    <Badge variant="muted" className={styles.tabBadge}>
      {filtered ? `${shown.length}/${issues.length}` : issues.length}
    </Badge>
  );
}

/** Status bar toggle for the Issues panel: the worst severity and the finding count once checked. */
export function IssuesStatus({
  issues,
  checked,
  open,
  onToggle,
}: {
  issues: readonly ScoreIssue[];
  checked: boolean;
  open: boolean;
  onToggle: () => void;
}) {
  const worst = worstSeverity(issues);
  const label = checked ? `Issues: ${issues.length} ${issues.length === 1 ? "finding" : "findings"}` : "Issues";
  return (
    <Button
      size="sm"
      variant="ghost"
      className={styles.status}
      aria-pressed={open}
      ariaLabel={label}
      tooltip={open ? "Hide issues" : "Show issues"}
      onClick={onToggle}
    >
      {worst ? <SeverityIcon severity={worst} size={12} /> : checked && <CircleCheck size={12} aria-hidden="true" />}
      {checked ? issues.length : "Issues"}
    </Button>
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
  | { kind: "message"; id: string; title: string; count?: number }
  | { kind: "issue"; id: string; issue: ScoreIssue; detail?: string; groupSeverity: Severity };

const ROW_ESTIMATE = { group: 32, message: 24, issue: 28, detail: 180 } as const;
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
    </div>
  );
}

function FindingsToolbar({
  issues,
  severities,
  onSeveritiesChange,
  groupBy,
  onGroupByChange,
  highlight,
  onHighlightChange,
  hasGroups,
  anyOpen,
  onToggleAll,
}: Pick<IssuesPanelProps, "issues" | "severities" | "onSeveritiesChange" | "highlight" | "onHighlightChange"> & {
  groupBy: GroupBy;
  onGroupByChange: (groupBy: GroupBy) => void;
  hasGroups: boolean;
  anyOpen: boolean;
  onToggleAll: () => void;
}) {
  return (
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
      <ButtonGroup ariaLabel="Group by" value={groupBy} onChange={onGroupByChange} options={GROUP_OPTIONS} />
      {highlight && onHighlightChange && (
        <Select
          aria-label="Highlight in score"
          triggerVariant="icon-button"
          fullWidth={false}
          active={highlight !== "off"}
          value={highlight}
          options={HIGHLIGHT_OPTIONS}
          onValueChange={(value) => {
            if (isScoreHighlight(value)) onHighlightChange(value);
          }}
        />
      )}
      <IconButton
        size="sm"
        className={styles.toggleAll}
        disabled={!hasGroups}
        tooltip={anyOpen ? "Collapse all groups" : "Expand all groups"}
        onClick={onToggleAll}
      >
        {anyOpen ? <ChevronsDownUp size={14} /> : <ChevronsUpDown size={14} />}
      </IconButton>
    </div>
  );
}

function SelectionFixBar({ fixes, onPreviewFixes }: { fixes: readonly FixProposal[]; onPreviewFixes: PreviewFixes }) {
  const title = selectionFixTitle(fixes.length);
  return (
    <div className={`${styles.fix} ${styles.selectionFix}`} role="region" aria-label="Selection fixes">
      <span>{fixes.length === 1 ? "1 fixable finding" : `${fixes.length} fixable findings`} in the selection</span>
      <Button size="xs" variant="ghost" onClick={() => onPreviewFixes(title, fixes)}>
        <Wrench size={12} aria-hidden="true" />
        {title}
      </Button>
    </div>
  );
}

function FindingsView({
  state,
  score,
  issues,
  severities,
  onSeveritiesChange,
  highlight,
  onHighlightChange,
  focus,
  onReveal,
  onPreviewFixes,
  selectionFixes,
}: IssuesPanelProps) {
  const [groupBy, setGroupBy] = useState<GroupBy>("rule");
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(() => new Set());
  const [selected, setSelected] = useState<SelectedFinding>();
  const [appliedFocus, setAppliedFocus] = useState<FocusedIssue>();
  const templates = state.kind === "report" ? state.report.ruleMessages : undefined;
  const groups = useMemo(
    () => groupIssues(issues, severities, groupBy, score, templates),
    [issues, severities, groupBy, score, templates],
  );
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
  // A finding chosen from its score marker is selected here, with its group opened.
  if (focus !== appliedFocus) {
    setAppliedFocus(focus);
    if (focus) {
      setSelected(focus);
      const group = groups.find((candidate) => candidate.issues.some((issue) => issue.finding === focus.finding));
      if (group && !isOpen(group)) setExpanded(new Set([...expanded, groupId(group)]));
    }
  }
  const rows = useMemo(
    () =>
      groups.flatMap((group): Row[] => {
        const id = groupId(group);
        const open = isOpen(group);
        const header: Row = { kind: "group", id, group, open };
        if (!open) return [header];
        // Message counts matter only when the group mixes kinds.
        const mixed = group.kinds.length > 1;
        return [
          header,
          ...group.kinds.flatMap(({ key, title, issues: kindIssues, detail }): Row[] => [
            ...(title === undefined
              ? []
              : [
                  { kind: "message" as const, id: `${id}:${key}`, title, count: mixed ? kindIssues.length : undefined },
                ]),
            ...kindIssues.map((issue, index): Row => ({
              kind: "issue",
              id: `${id}:${key}:${index}`,
              issue,
              detail: detail(issue),
              groupSeverity: group.severity,
            })),
          ]),
        ];
      }),
    [groups, groupId, isOpen],
  );
  const partLabel = useMemo(() => scorePartLabel(score), [score]);
  const revealKey = rows.find((row) => row.kind === "issue" && row.issue.finding === appliedFocus?.finding)?.id;
  // A new focus is a new request, so a re-chosen marker scrolls its row back into view.
  const revealRow = useMemo(
    () => (appliedFocus && revealKey ? { key: revealKey } : undefined),
    [appliedFocus, revealKey],
  );
  const estimateSize = useCallback(
    (row: Row) =>
      row.kind === "group"
        ? ROW_ESTIMATE.group
        : row.kind === "message"
          ? ROW_ESTIMATE.message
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
    if (row.kind === "message") {
      return (
        <p className={styles.groupMessage}>
          {row.title}
          {row.count !== undefined && <span className={styles.count}>{row.count}</span>}
        </p>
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
          // The group header shows the severity; a row repeats it only when it differs.
          leading={
            issue.finding.severity === row.groupSeverity ? (
              <span className={styles.rowIconSpace} aria-hidden="true" />
            ) : (
              <SeverityIcon severity={issue.finding.severity} size={12} />
            )
          }
          trailing={
            issue.proposal && <Wrench className={styles.fixMark} size={12} role="img" aria-label="Fix available" />
          }
          onClick={() => setSelected({ finding: issue.finding, navigation: onReveal(issue) })}
        >
          <span className={styles.rowText}>
            {measure && <span className={styles.rowMeasure}>{measure}</span>}
            <span className={styles.rowContext}>{context}</span>
            {row.detail && <span className={styles.rowMessage}>{row.detail}</span>}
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
      <FindingsToolbar
        issues={issues}
        severities={severities}
        onSeveritiesChange={onSeveritiesChange}
        groupBy={groupBy}
        onGroupByChange={setGroupBy}
        highlight={highlight}
        onHighlightChange={onHighlightChange}
        hasGroups={groups.length > 0}
        anyOpen={anyOpen}
        onToggleAll={() => setExpanded(anyOpen ? new Set() : new Set(groups.map(groupId)))}
      />
      <ProposalStatus proposals={state.proposals} />
      {onPreviewFixes && selectionFixes && selectionFixes.length > 0 && (
        <SelectionFixBar fixes={selectionFixes} onPreviewFixes={onPreviewFixes} />
      )}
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
          reveal={revealRow}
        />
      )}
      <CoverageSummary report={state.report} partLabel={partLabel} />
    </div>
  );
}

export function IssuesPanel(props: IssuesPanelProps) {
  const [view, setView] = useState<IssuesView>("findings");
  const [seenFocus, setSeenFocus] = useState(props.focus);
  const { config, state } = props;
  // Keep the last report's rules while a level change re-checks, so the list doesn't empty and refill.
  const [lastReport, setLastReport] = useState(state.kind === "report" ? state : undefined);
  if (state.kind === "report" && state !== lastReport) setLastReport(state);
  if (state.kind === "idle" && lastReport) setLastReport(undefined);
  const rulesSource = state.kind === "report" ? state : state.kind === "pending" ? lastReport : undefined;
  // Choosing a score marker shows its finding, even from the Rules view.
  if (props.focus !== seenFocus) {
    setSeenFocus(props.focus);
    if (props.focus) setView("findings");
  }
  const tabs: TabDef[] = [
    state.kind === "report"
      ? { ...FINDINGS_TAB, badge: <FindingsBadge issues={props.issues} severities={props.severities} /> }
      : FINDINGS_TAB,
    RULES_TAB,
  ];
  return (
    <div className={styles.panel}>
      <Tabs
        tabs={tabs}
        activeTab={view}
        onTabChange={(id) => setView(id === "rules" ? "rules" : "findings")}
        variant="panel"
      >
        {view === "rules" ? (
          <RulesPanel config={config} report={rulesSource?.report} catalog={rulesSource?.rules} />
        ) : (
          <FindingsView {...props} />
        )}
      </Tabs>
    </div>
  );
}
