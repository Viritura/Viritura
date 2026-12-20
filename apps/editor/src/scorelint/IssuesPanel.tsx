import { useMemo, useState } from "react";
import type { ReactNode } from "react";
import { Button, Checkbox, FormInput } from "@viritura/ui";
import type { Score } from "@viritura/core";
import type { MeasureRange } from "../store/selectionUtils";
import type { ScoreIssue } from "./anchors";
import type { AnalysisState, ProposalState } from "./analysisSession";
import type { FixProposal } from "./proposals";
import type { CoverageStatus, Report } from "./report";
import styles from "./IssuesPanel.module.css";

type PreviewFixes = (title: string, proposals: readonly FixProposal[]) => void;

interface IssuesPanelProps {
  state: AnalysisState;
  score: Score | null;
  scope: MeasureRange | null;
  issues: readonly ScoreIssue[];
  onReveal: (issue: ScoreIssue) => string | undefined;
  onPreviewFixes?: PreviewFixes;
}

const SEVERITY_ORDER = { error: 0, warning: 1, info: 2 };
const COVERAGE_LABEL: Record<CoverageStatus, string> = {
  checked: "Checked",
  partial: "Partially checked",
  notChecked: "Not checked",
  disabled: "Disabled",
};

function partName(issue: ScoreIssue, score: Score | null): string {
  const { partId } = issue.finding.location;
  const partIndex = issue.anchor?.partIndex;
  if (partIndex !== undefined) return score?.parts[partIndex]?.name || partId || `Part ${partIndex + 1}`;
  if (partId !== undefined) return score?.parts.find((part) => part.id === partId)?.name || partId;
  return "Score";
}

function measureLabel(issue: ScoreIssue): string | undefined {
  const { measure, measureIndex } = issue.finding.location;
  return measure ?? (measureIndex === undefined ? undefined : String(measureIndex + 1));
}

function locationLabel(issue: ScoreIssue, score: Score | null): string {
  const measure = measureLabel(issue);
  const { staff, voice } = issue.finding.location;
  return [
    partName(issue, score),
    measure === undefined ? null : `Measure ${measure}`,
    staff === undefined ? null : `Staff ${staff}`,
    voice ? `Voice ${voice.replace(/^sequence-/, "")}` : null,
  ]
    .filter(Boolean)
    .join(" · ");
}

function inScope(issue: ScoreIssue, scope: MeasureRange | null): boolean {
  if (!scope || !issue.anchor) return false;
  const { partIndex, measureIndex } = issue.anchor;
  return (
    measureIndex >= scope.startMeasure &&
    measureIndex <= scope.endMeasure &&
    (partIndex === undefined || (partIndex >= scope.startPart && partIndex <= scope.endPart))
  );
}

function CoverageSummary({ report }: { report: Report }) {
  const summary = Object.entries(COVERAGE_LABEL).map(([status, label]) => {
    const count = report.coverage.filter((item) => item.status === status).length;
    return `${count} ${label.toLowerCase()}`;
  });
  return (
    <details className={styles.coverage}>
      <summary>Check coverage: {summary.join(", ")}</summary>
      <p>External plug-ins and native-only checks are not checked in this editor.</p>
      {report.coverage.length === 0 && <p>Scorelint did not report any rule coverage.</p>}
      <ul>
        {report.coverage.map(({ ruleId, status, reasons }) => (
          <li key={ruleId}>
            <strong>{COVERAGE_LABEL[status]}</strong> {ruleId}
            {reasons?.length ? `: ${reasons.join("; ")}` : ""}
          </li>
        ))}
        {report.limitations.map(({ message, partId }, index) => (
          <li key={`${partId}-${index}`}>
            {partId ? `${partId}: ` : ""}
            {message}
          </li>
        ))}
      </ul>
    </details>
  );
}

function FindingDetail({
  issue,
  score,
  navigation,
  onPreviewFixes,
}: {
  issue: ScoreIssue;
  score: Score | null;
  navigation?: string;
  onPreviewFixes?: PreviewFixes;
}) {
  const { finding, proposal } = issue;
  return (
    <section className={styles.detail} aria-label="Finding details">
      <h3>{finding.ruleId}</h3>
      <p>
        <strong className={styles.severity} data-severity={finding.severity}>
          {finding.severity}
        </strong>{" "}
        {locationLabel(issue, score)}
      </p>
      <p>{finding.message}</p>
      {finding.excerpt && (
        <p>
          <strong>Passage:</strong> {finding.excerpt}
        </p>
      )}
      <FindingNotes heading="Assumptions" items={finding.assumptions} />
      <FindingNotes heading="Evidence" items={finding.evidence} />
      {proposal && onPreviewFixes && (
        <p className={styles.fix}>
          <span>
            <strong>Proposed fix:</strong> {proposal.description}
          </span>
          <Button size="sm" onClick={() => onPreviewFixes(`Preview fix: ${finding.ruleId}`, [proposal])}>
            Preview fix
          </Button>
        </p>
      )}
      {navigation && <p role="status">{navigation}</p>}
    </section>
  );
}

function ProposalStatus({ proposals }: { proposals: ProposalState }) {
  switch (proposals.kind) {
    case "pending":
      return (
        <p className={styles.status} role="status">
          Preparing proposed fixes
        </p>
      );
    case "unavailable":
      return <p className={styles.status}>This Scorelint version does not propose fixes.</p>;
    case "error":
      return (
        <p className={styles.status} role="alert">
          Scorelint could not propose fixes: {proposals.message}
        </p>
      );
    case "ready":
      return null;
  }
}

function FindingNotes({ heading, items }: { heading: string; items?: readonly string[] }) {
  if (!items?.length) return null;
  return (
    <section>
      <h4>{heading}</h4>
      <ul>
        {items.map((item, index) => (
          <li key={index}>{item}</li>
        ))}
      </ul>
    </section>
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

export function IssuesPanel({ state, score, scope, issues, onReveal, onPreviewFixes }: IssuesPanelProps) {
  const [measure, setMeasure] = useState("");
  const [selectionOnly, setSelectionOnly] = useState(false);
  const [selected, setSelected] = useState<{ issue: ScoreIssue; navigation?: string }>();
  const groups = useMemo(() => {
    const filtered = issues.filter(
      (issue) =>
        (!selectionOnly || inScope(issue, scope)) && (!measure.trim() || measureLabel(issue) === measure.trim()),
    );
    const sorted = filtered.toSorted(
      (left, right) =>
        SEVERITY_ORDER[left.finding.severity] - SEVERITY_ORDER[right.finding.severity] ||
        left.finding.ruleId.localeCompare(right.finding.ruleId) ||
        partName(left, score).localeCompare(partName(right, score)),
    );
    const byRule = Map.groupBy(sorted, (issue) => `${issue.finding.severity} · ${issue.finding.ruleId}`);
    return new Map(
      [...byRule].map(([heading, items]) => [heading, Map.groupBy(items, (issue) => partName(issue, score))]),
    );
  }, [issues, measure, scope, score, selectionOnly]);
  const fixesByRule = useMemo(() => {
    const fixable = issues.flatMap(({ proposal }) => (proposal ? [proposal] : []));
    return Map.groupBy(fixable, (proposal) => proposal.ruleId);
  }, [issues]);
  if (state.kind === "idle") return <p className={styles.status}>Open a score to check it for issues.</p>;
  if (state.kind === "pending")
    return (
      <p className={styles.status} role="status">
        Checking the current score…
      </p>
    );
  if (state.kind === "error")
    return (
      <p className={styles.status} role="alert">
        Scorelint could not check this score: {state.message}
      </p>
    );
  const active = selected && issues.includes(selected.issue) ? selected : undefined;

  return (
    <div className={styles.panel}>
      <div className={styles.filters}>
        <strong role="status">
          {issues.length} {issues.length === 1 ? "finding" : "findings"}
        </strong>
        <label>
          Measure{" "}
          <FormInput
            className={styles.measure}
            value={measure}
            onChange={(event) => setMeasure(event.target.value)}
            placeholder="All"
          />
        </label>
        <Checkbox
          label="Current selection"
          checked={selectionOnly}
          onChange={(event) => setSelectionOnly(event.target.checked)}
        />
      </div>
      <CoverageSummary report={state.report} />
      <ProposalStatus proposals={state.proposals} />
      <div className={styles.split}>
        <div className={styles.findings} aria-label="Findings">
          {!issues.length && <p>No findings from the checks that ran. See check coverage for what was not checked.</p>}
          {issues.length > 0 && !groups.size && <p>No findings match these filters.</p>}
          {[...groups].map(([heading, parts]) => {
            const ruleId = heading.slice(heading.indexOf(" · ") + 3);
            const fixes = fixesByRule.get(ruleId) ?? [];
            const count = [...parts.values()].reduce((total, items) => total + items.length, 0);
            const title = `Fix all ${fixes.length} ${ruleId}`;
            return (
              <section key={heading}>
                <div className={styles.rule}>
                  <h3>
                    {heading} ({count})
                  </h3>
                  {onPreviewFixes && fixes.length > 1 && (
                    <Button size="sm" onClick={() => onPreviewFixes(title, fixes)}>
                      {title}
                    </Button>
                  )}
                </div>
                {[...parts].map(([part, items]) => (
                  <section key={part}>
                    <h4>
                      {part} ({items.length})
                    </h4>
                    <ul>
                      {items.map((issue, index) => (
                        <li key={index}>
                          <Button
                            className={styles.finding}
                            aria-pressed={active?.issue === issue}
                            onClick={() => setSelected({ issue, navigation: onReveal(issue) })}
                          >
                            <span className={styles.dot} data-severity={issue.finding.severity} aria-hidden="true" />
                            <span>
                              <strong>{locationLabel(issue, score)}</strong>
                              <span>{issue.finding.message}</span>
                            </span>
                          </Button>
                        </li>
                      ))}
                    </ul>
                  </section>
                ))}
              </section>
            );
          })}
        </div>
        {active && (
          <FindingDetail
            issue={active.issue}
            score={score}
            navigation={active.navigation}
            onPreviewFixes={onPreviewFixes}
          />
        )}
      </div>
    </div>
  );
}
