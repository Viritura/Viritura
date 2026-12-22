import type { Score } from "@viritura/core";
import type { ScoreIssue } from "./anchors";
import type { PartLabel } from "./coverageDigest";
import type { RuleMessages, Severity } from "./report";

export type GroupBy = "rule" | "part";

export interface IssueGroup {
  key: string;
  title: string;
  /** Worst severity in the group, shown as the group's icon. */
  severity: Severity;
  /** Set only when grouping by rule, so the header can offer Fix all. */
  ruleId?: string;
  /** Findings sub-grouped by kind of message, most frequent first. */
  kinds: MessageKind[];
  issues: ScoreIssue[];
}

/**
 * Findings that share a kind of message: the same rule `messageId`, or the same text
 * when the report has no IDs. `title` is shown once above them; rows then show only
 * `detail(issue)`. Kinds without a title list each finding's full message instead.
 */
interface MessageKind {
  key: string;
  title?: string;
  issues: ScoreIssue[];
  detail: (issue: ScoreIssue) => string | undefined;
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

/**
 * Location detail beyond the row's measure and part, such as "Staff 2 · Voice 2".
 * The staff is named only in multi-staff parts and the voice only past the first.
 */
export function precisionLabel(issue: ScoreIssue, score: Score | null): string | undefined {
  const { staff, voice } = issue.finding.location;
  const voiceNumber = voice?.replace(/^sequence-/, "");
  const multiStaff = (scorePart(issue, score)?.staves ?? 1) > 1;
  return (
    [
      staff !== undefined && multiStaff ? `Staff ${staff}` : null,
      voiceNumber && voiceNumber !== "1" ? `Voice ${voiceNumber}` : null,
    ]
      .filter(Boolean)
      .join(" · ") || undefined
  );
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

const PLACEHOLDER = /\{\{\s*(\w+)\s*\}\}/g;

/**
 * Fills a template with the arguments every finding of the kind shares and marks
 * the rest as ‹name›; the varying values become each row's detail.
 */
function templatedKind(key: string, template: string, items: ScoreIssue[]): MessageKind {
  const names = [...new Set(Array.from(template.matchAll(PLACEHOLDER), (match) => match[1]!))];
  const value = (issue: ScoreIssue, name: string) => issue.finding.data?.[name];
  const varying = names.filter((name) => items.some((issue) => value(issue, name) !== value(items[0]!, name)));
  const title = template.replace(PLACEHOLDER, (_, name: string) =>
    varying.includes(name) ? `‹${name}›` : (value(items[0]!, name) ?? `‹${name}›`),
  );
  return {
    key,
    title,
    issues: items,
    detail: (issue) =>
      varying
        .map((name) => value(issue, name))
        .filter(Boolean)
        .join(" · ") || undefined,
  };
}

/**
 * Sub-groups a group's findings by message kind. A kind gets a title when it has a
 * template, repeats, or is the group's only finding; one-off texts stay as plain rows.
 */
function messageKinds(items: readonly ScoreIssue[], templates: RuleMessages | undefined): MessageKind[] {
  const keyOf = ({ finding }: ScoreIssue) =>
    finding.messageId === undefined ? `text:${finding.message}` : `id:${finding.ruleId}/${finding.messageId}`;
  const kinds: MessageKind[] = [];
  const loose = new Set<ScoreIssue>();
  const buckets = [...Map.groupBy(items, keyOf)].toSorted((left, right) => right[1].length - left[1].length);
  for (const [key, bucket] of buckets) {
    const { ruleId, messageId, message } = bucket[0]!.finding;
    const template = messageId === undefined ? undefined : templates?.[ruleId]?.[messageId];
    const sameText = bucket.every((issue) => issue.finding.message === message);
    if (template !== undefined) kinds.push(templatedKind(key, template, bucket));
    else if (sameText && (bucket.length > 1 || items.length === 1))
      kinds.push({ key, title: message, issues: bucket, detail: () => undefined });
    else for (const issue of bucket) loose.add(issue);
  }
  // One-off messages keep the group's score order.
  if (loose.size)
    kinds.push({
      key: "loose",
      issues: items.filter((issue) => loose.has(issue)),
      detail: (issue) => issue.finding.message,
    });
  return kinds;
}

export function groupIssues(
  issues: readonly ScoreIssue[],
  severities: ReadonlySet<Severity>,
  groupBy: GroupBy,
  score: Score | null,
  templates?: RuleMessages,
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
    kinds: messageKinds(items, templates),
    issues: items,
  }));
  // Rule groups already follow the severity-first sort; parts read best in score order.
  if (groupBy === "rule") return groups;
  const partOrder = (group: IssueGroup) => group.issues[0]?.anchor?.partIndex ?? Number.MAX_SAFE_INTEGER;
  return groups.toSorted((left, right) => partOrder(left) - partOrder(right) || left.key.localeCompare(right.key));
}
