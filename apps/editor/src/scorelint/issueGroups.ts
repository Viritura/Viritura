import type { Score } from "@viritura/core";
import type { MeasureRange } from "../store/selectionUtils";
import type { ScoreIssue } from "./anchors";
import type { Severity } from "./report";

export type GroupBy = "rule" | "part" | "severity";
export type SeverityFilter = Severity | "all";

export interface IssueFilters {
  severity: SeverityFilter;
  measure: string;
  selectionOnly: boolean;
}

export interface IssueGroup {
  key: string;
  title: string;
  /** Worst severity in the group, shown as the group's icon. */
  severity: Severity;
  /** Set only when grouping by rule, so the header can offer Fix all. */
  ruleId?: string;
  issues: ScoreIssue[];
}

export const SEVERITY_ORDER: Record<Severity, number> = { error: 0, warning: 1, info: 2 };
export const SEVERITY_LABEL: Record<Severity, string> = { error: "Error", warning: "Warning", info: "Info" };
const SEVERITY_GROUP_TITLE: Record<Severity, string> = { error: "Errors", warning: "Warnings", info: "Info" };

function scorePart(issue: ScoreIssue, score: Score | null) {
  const partIndex = issue.anchor?.partIndex;
  if (partIndex !== undefined) return score?.parts[partIndex];
  const { partId } = issue.finding.location;
  return partId === undefined ? undefined : score?.parts.find((part) => part.id === partId);
}

export function partName(issue: ScoreIssue, score: Score | null): string {
  const { partId } = issue.finding.location;
  const partIndex = issue.anchor?.partIndex;
  const name = scorePart(issue, score)?.name;
  if (name) return name;
  if (partId !== undefined) return partId;
  return partIndex === undefined ? "Score" : `Part ${partIndex + 1}`;
}

function partShortName(issue: ScoreIssue, score: Score | null): string {
  return scorePart(issue, score)?.shortName || partName(issue, score);
}

export function measureLabel(issue: ScoreIssue): string | undefined {
  const { measure, measureIndex } = issue.finding.location;
  return measure ?? (measureIndex === undefined ? undefined : String(measureIndex + 1));
}

/** Full location for the detail view, for example "Flute · Measure 12 · Staff 1 · Voice 1". */
export function locationLabel(issue: ScoreIssue, score: Score | null): string {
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

/** Compact row location such as "m.145 · Bar. Sax.", omitting the part when rows are grouped by part. */
export function compactLocation(issue: ScoreIssue, score: Score | null, groupBy: GroupBy): string {
  const measure = measureLabel(issue);
  return [measure === undefined ? null : `m.${measure}`, groupBy === "part" ? null : partShortName(issue, score)]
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

function measureOrder(issue: ScoreIssue): number {
  const { measure, measureIndex } = issue.finding.location;
  return issue.anchor?.measureIndex ?? measureIndex ?? (Number(measure) || Number.MAX_SAFE_INTEGER);
}

function groupKey(issue: ScoreIssue, score: Score | null, groupBy: GroupBy): string {
  switch (groupBy) {
    case "rule":
      return issue.finding.ruleId;
    case "part":
      return partName(issue, score);
    case "severity":
      return issue.finding.severity;
  }
}

export function groupIssues(
  issues: readonly ScoreIssue[],
  { severity, measure, selectionOnly }: IssueFilters,
  groupBy: GroupBy,
  score: Score | null,
  scope: MeasureRange | null,
): IssueGroup[] {
  const wanted = measure.trim();
  const filtered = issues.filter(
    (issue) =>
      (severity === "all" || issue.finding.severity === severity) &&
      (!selectionOnly || inScope(issue, scope)) &&
      (!wanted || measureLabel(issue) === wanted),
  );
  const sorted = filtered.toSorted(
    (left, right) =>
      SEVERITY_ORDER[left.finding.severity] - SEVERITY_ORDER[right.finding.severity] ||
      left.finding.ruleId.localeCompare(right.finding.ruleId) ||
      measureOrder(left) - measureOrder(right) ||
      partName(left, score).localeCompare(partName(right, score)),
  );
  const groups = [...Map.groupBy(sorted, (issue) => groupKey(issue, score, groupBy))].map(([key, items]) => {
    // Items follow the severity-first sort, so the first is the worst.
    const worst = items[0]?.finding.severity ?? "info";
    return {
      key,
      title: groupBy === "severity" ? SEVERITY_GROUP_TITLE[worst] : key,
      severity: worst,
      ruleId: groupBy === "rule" ? key : undefined,
      issues: items,
    };
  });
  // Rule and severity groups already follow the severity-first sort; parts read best in score order.
  if (groupBy !== "part") return groups;
  const partOrder = (group: IssueGroup) => group.issues[0]?.anchor?.partIndex ?? Number.MAX_SAFE_INTEGER;
  return groups.toSorted((left, right) => partOrder(left) - partOrder(right) || left.key.localeCompare(right.key));
}
