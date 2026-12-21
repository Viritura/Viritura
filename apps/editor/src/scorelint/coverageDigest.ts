import type { CoverageStatus, Report } from "./report";

/** Report statuses, plus rules Scorelint skipped because the score has nothing for them to check. */
export type CoverageGroup = CoverageStatus | "notApplicable";

const COVERAGE_ORDER: readonly CoverageGroup[] = ["notChecked", "partial", "disabled", "checked", "notApplicable"];
export const COVERAGE_LABEL: Record<CoverageGroup, string> = {
  checked: "Checked",
  partial: "Partially checked",
  notChecked: "Not checked",
  disabled: "Disabled",
  notApplicable: "Not applicable",
};
const COVERAGE_SHORT: Record<CoverageGroup, string> = {
  checked: "checked",
  partial: "partial",
  notChecked: "not checked",
  disabled: "disabled",
  notApplicable: "not applicable",
};

const NOT_APPLICABLE = /^no applicable material/i;

interface CoverageRow {
  key: string;
  label: string;
  notes: string[];
}

export interface CoverageSection {
  status: CoverageGroup;
  rows: CoverageRow[];
}

/** Resolves a report part ID (for example "P25") to the name shown in the score. */
export type PartLabel = (partId: string) => string;

const PART_REASON = /^([^\s:]+): (.+)$/;

/** Collapses per-part reasons ("P10: no range", "P11: no range") into "2 parts: no range". */
export function summarizeReasons(reasons: readonly string[], partLabel: PartLabel = (id) => id): string[] {
  const byMessage = new Map<string, string[]>();
  const plain: string[] = [];
  for (const reason of reasons) {
    const match = PART_REASON.exec(reason);
    if (!match) {
      plain.push(reason);
      continue;
    }
    const [, part = "", message = reason] = match;
    byMessage.set(message, [...(byMessage.get(message) ?? []), part]);
  }
  const grouped = [...byMessage].map(([message, parts]) =>
    parts.length === 1 ? `${partLabel(parts[0]!)}: ${message}` : `${parts.length} parts: ${message}`,
  );
  return [...new Set([...grouped, ...plain])];
}

function coverageGroup({ status, reasons }: Report["coverage"][number]): CoverageGroup {
  const applicable = !reasons?.length || !reasons.every((reason) => NOT_APPLICABLE.test(reason));
  return status === "notChecked" && !applicable ? "notApplicable" : status;
}

/** One-line summary such as "2 checked · 9 partial · 2 not checked". Zero counts are omitted. */
export function coverageLine(report: Report): string {
  const counts = new Map<CoverageGroup, number>();
  for (const item of report.coverage) {
    const group = coverageGroup(item);
    counts.set(group, (counts.get(group) ?? 0) + 1);
  }
  const parts = (["checked", "partial", "notChecked", "disabled", "notApplicable"] as const)
    .filter((status) => counts.has(status))
    .map((status) => `${counts.get(status)} ${COVERAGE_SHORT[status]}`);
  return parts.length ? parts.join(" · ") : "no rules reported";
}

/** Coverage rows grouped by status, least-checked first and not-applicable rules last. */
export function coverageSections(report: Report, partLabel?: PartLabel): CoverageSection[] {
  const sections = COVERAGE_ORDER.map((status) => ({
    status,
    rows: report.coverage
      .filter((item) => coverageGroup(item) === status)
      .map(({ ruleId, reasons }) => ({
        key: ruleId,
        label: ruleId,
        // The section heading already says why a not-applicable rule did not run.
        notes: status === "notApplicable" ? [] : summarizeReasons(reasons ?? [], partLabel),
      })),
  }));
  return sections.filter((section) => section.rows.length > 0);
}

export function limitationNotes(report: Report, partLabel?: PartLabel): string[] {
  return summarizeReasons(
    report.limitations.map(({ message, partId }) => (partId ? `${partId}: ${message}` : message)),
    partLabel,
  );
}
