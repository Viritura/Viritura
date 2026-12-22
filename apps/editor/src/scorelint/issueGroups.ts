import type { Score } from "@viritura/core";
import type { ScoreIssue } from "./anchors";
import type { PartLabel } from "./coverageDigest";
import type { Severity } from "./report";

export type GroupBy = "rule" | "part";

export interface IssueGroup {
  key: string;
  title: string;
  /** Worst severity in the group, shown as the group's icon. */
  severity: Severity;
  /** Set only when grouping by rule, so the header can offer Fix all. */
  ruleId?: string;
  /** The group's most common message, shown once under the header; rows with it omit their text. */
  sharedMessage?: string;
  issues: ScoreIssue[];
}

export const SEVERITIES: readonly Severity[] = ["error", "warning", "info"];
export const SEVERITY_ORDER: Record<Severity, number> = { error: 0, warning: 1, info: 2 };
export const SEVERITY_LABEL: Record<Severity, string> = { error: "Error", warning: "Warning", info: "Info" };

function scorePart(issue: ScoreIssue, score: Score | null) {
  const partIndex = issue.anchor?.partIndex;
  if (partIndex !== undefined) return score?.parts[partIndex];
  const { partId } = issue.finding.location;
  return partId === undefined ? undefined : score?.parts.find((part) => part.id === partId);
}

function partName(issue: ScoreIssue, score: Score | null): string {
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

/** Resolves report part IDs to score part names, keeping the ID when the score has no such part. */
export function scorePartLabel(score: Score | null): PartLabel {
  return (partId) => score?.parts.find((part) => part.id === partId)?.name || partId;
}

function measureLabel(issue: ScoreIssue): string | undefined {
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

export interface RowLocation {
  /** Measure label such as "m.145". */
  measure?: string;
  /** What the group does not already say: the part when grouped by rule, the rule when grouped by part. */
  context: string;
}

/** Row location split so the measure and part can lead the row. */
export function rowLocation(issue: ScoreIssue, score: Score | null, groupBy: GroupBy): RowLocation {
  const measure = measureLabel(issue);
  return {
    measure: measure === undefined ? undefined : `m.${measure}`,
    context: groupBy === "part" ? issue.finding.ruleId : partShortName(issue, score),
  };
}

function measureOrder(issue: ScoreIssue): number {
  const { measure, measureIndex } = issue.finding.location;
  return issue.anchor?.measureIndex ?? measureIndex ?? (Number(measure) || Number.MAX_SAFE_INTEGER);
}

/** The group's most common message when it repeats; rows with it omit their own text. */
function sharedMessage(items: readonly ScoreIssue[]): string | undefined {
  const counts = new Map<string, number>();
  for (const { finding } of items) counts.set(finding.message, (counts.get(finding.message) ?? 0) + 1);
  let best: [string, number] | undefined;
  for (const entry of counts) if (!best || entry[1] > best[1]) best = entry;
  return best && (best[1] > 1 || items.length === 1) ? best[0] : undefined;
}

export function groupIssues(
  issues: readonly ScoreIssue[],
  severities: ReadonlySet<Severity>,
  groupBy: GroupBy,
  score: Score | null,
): IssueGroup[] {
  const filtered = issues.filter((issue) => severities.has(issue.finding.severity));
  const sorted = filtered.toSorted(
    (left, right) =>
      SEVERITY_ORDER[left.finding.severity] - SEVERITY_ORDER[right.finding.severity] ||
      left.finding.ruleId.localeCompare(right.finding.ruleId) ||
      measureOrder(left) - measureOrder(right) ||
      partName(left, score).localeCompare(partName(right, score)),
  );
  const keyOf = (issue: ScoreIssue) => (groupBy === "rule" ? issue.finding.ruleId : partName(issue, score));
  const groups = [...Map.groupBy(sorted, keyOf)].map(([key, items]) => ({
    key,
    title: key,
    // Items follow the severity-first sort, so the first is the worst.
    severity: items[0]?.finding.severity ?? "info",
    ruleId: groupBy === "rule" ? key : undefined,
    sharedMessage: sharedMessage(items),
    issues: items,
  }));
  // Rule groups already follow the severity-first sort; parts read best in score order.
  if (groupBy === "rule") return groups;
  const partOrder = (group: IssueGroup) => group.issues[0]?.anchor?.partIndex ?? Number.MAX_SAFE_INTEGER;
  return groups.toSorted((left, right) => partOrder(left) - partOrder(right) || left.key.localeCompare(right.key));
}
