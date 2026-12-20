import type { CoverageStatus, Report } from "./report";

const COVERAGE_ORDER: readonly CoverageStatus[] = ["notChecked", "partial", "disabled", "checked"];
export const COVERAGE_LABEL: Record<CoverageStatus, string> = {
  checked: "Checked",
  partial: "Partially checked",
  notChecked: "Not checked",
  disabled: "Disabled",
};
const COVERAGE_SHORT: Record<CoverageStatus, string> = {
  checked: "checked",
  partial: "partial",
  notChecked: "not checked",
  disabled: "disabled",
};

export interface CoverageRow {
  key: string;
  label: string;
  notes: string[];
}

export interface CoverageSection {
  status: CoverageStatus;
  rows: CoverageRow[];
}

const PART_REASON = /^([^\s:]+): (.+)$/;

/** Collapses per-part reasons ("P10: no range", "P11: no range") into "2 parts: no range". */
export function summarizeReasons(reasons: readonly string[]): string[] {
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
    parts.length === 1 ? `${parts[0]}: ${message}` : `${parts.length} parts: ${message}`,
  );
  return [...new Set([...grouped, ...plain])];
}

function coverageCounts(report: Report): Record<CoverageStatus, number> {
  const counts = { checked: 0, partial: 0, notChecked: 0, disabled: 0 };
  for (const { status } of report.coverage) counts[status] += 1;
  return counts;
}

/** One-line summary such as "2 checked · 9 partial · 2 not checked". Zero counts are omitted. */
export function coverageLine(report: Report): string {
  const counts = coverageCounts(report);
  const parts = (["checked", "partial", "notChecked", "disabled"] as const)
    .filter((status) => counts[status] > 0)
    .map((status) => `${counts[status]} ${COVERAGE_SHORT[status]}`);
  return parts.length ? parts.join(" · ") : "no rules reported";
}

/** Coverage rows grouped by status, least-checked first, with score-wide limitations as their own rows. */
export function coverageSections(report: Report): CoverageSection[] {
  const sections = COVERAGE_ORDER.map((status) => ({
    status,
    rows: report.coverage
      .filter((item) => item.status === status)
      .map(({ ruleId, reasons }) => ({ key: ruleId, label: ruleId, notes: summarizeReasons(reasons ?? []) })),
  }));
  return sections.filter((section) => section.rows.length > 0);
}

export function limitationNotes(report: Report): string[] {
  return summarizeReasons(
    report.limitations.map(({ message, partId }) => (partId ? `${partId}: ${message}` : message)),
  );
}
