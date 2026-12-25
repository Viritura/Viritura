import { useId, useState } from "react";
import { ListRow } from "@viritura/ui";
import { ChevronRight, ShieldExclamationPoint } from "lucide-react";
import type { Report } from "./report";
import { COVERAGE_LABEL, coverageLine, coverageSections, limitationNotes, type PartLabel } from "./coverageDigest";
import styles from "./IssuesPanel.module.css";

/**
 * One-line coverage summary that expands into a compact list grouped by status.
 * It always carries a caution icon: this editor never runs external or native-only
 * checks, so even a fully "checked" line is not a clean, complete pass.
 */
export function CoverageSummary({ report, partLabel }: { report: Report; partLabel?: PartLabel }) {
  const [open, setOpen] = useState(false);
  const listId = useId();
  const limitations = limitationNotes(report, partLabel);
  return (
    <div className={styles.coverage}>
      <ListRow
        density="compact"
        className={styles.coverageToggle}
        aria-expanded={open}
        aria-controls={listId}
        leading={
          <>
            <ChevronRight className={styles.chevron} data-open={open || undefined} size={14} aria-hidden="true" />
            <ShieldExclamationPoint className={styles.coverageIcon} size={14} aria-hidden="true" />
          </>
        }
        onClick={() => setOpen(!open)}
      >
        Coverage: {coverageLine(report)}
      </ListRow>
      {open && (
        <div id={listId} className={styles.coverageList}>
          <p className={styles.muted}>External plug-ins and native-only checks are not checked in this editor.</p>
          {report.coverage.length === 0 && <p className={styles.muted}>Scorelint did not report any rule coverage.</p>}
          {coverageSections(report, partLabel).map(({ status, rows }) => (
            <section key={status} className={styles.coverageSection} data-status={status}>
              <h4>
                {COVERAGE_LABEL[status]} <span className={styles.count}>{rows.length}</span>
              </h4>
              <ul>
                {rows.map(({ key, label, notes }) => (
                  <li key={key}>
                    <span className={styles.ruleId}>{label}</span>
                    {notes.length > 0 && <span className={styles.muted}>{notes.join("; ")}</span>}
                  </li>
                ))}
              </ul>
            </section>
          ))}
          {limitations.length > 0 && (
            <section className={styles.coverageSection}>
              <h4>
                Limitations <span className={styles.count}>{limitations.length}</span>
              </h4>
              <ul>
                {limitations.map((note) => (
                  <li key={note}>
                    <span className={styles.muted}>{note}</span>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>
      )}
    </div>
  );
}
