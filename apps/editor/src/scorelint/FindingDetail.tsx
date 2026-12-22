import { Button } from "@viritura/ui";
import { Wrench } from "lucide-react";
import type { Score } from "@viritura/core";
import type { ScoreIssue } from "./anchors";
import type { FixProposal } from "./proposals";
import { SEVERITY_LABEL, locationLabel } from "./issueGroups";
import { RuleLevelSelect } from "./RulesPanel";
import { SeverityIcon } from "./SeverityIcon";
import type { ProjectConfigControls } from "./useProjectConfig";
import styles from "./IssuesPanel.module.css";

export type PreviewFixes = (title: string, proposals: readonly FixProposal[]) => void;

function FindingNotes({ heading, items }: { heading: string; items?: readonly string[] }) {
  if (!items?.length) return null;
  return (
    <section className={styles.notes}>
      <h4>{heading}</h4>
      <ul>
        {items.map((item, index) => (
          <li key={index}>{item}</li>
        ))}
      </ul>
    </section>
  );
}

export function FindingDetail({
  issue,
  score,
  navigation,
  onPreviewFixes,
  config,
}: {
  issue: ScoreIssue;
  score: Score | null;
  navigation?: string;
  onPreviewFixes?: PreviewFixes;
  config?: ProjectConfigControls;
}) {
  const { finding, proposal } = issue;
  return (
    <section className={styles.detail} aria-label="Finding details">
      <header className={styles.detailHeader}>
        <SeverityIcon severity={finding.severity} />
        <h3 className={styles.ruleId}>{finding.ruleId}</h3>
        <span className={styles.severityLabel} data-severity={finding.severity}>
          {SEVERITY_LABEL[finding.severity]}
        </span>
      </header>
      <p className={styles.muted}>{locationLabel(issue, score)}</p>
      <p>{finding.message}</p>
      {finding.excerpt && (
        <p>
          <span className={styles.muted}>Passage:</span> {finding.excerpt}
        </p>
      )}
      <FindingNotes heading="Assumptions" items={finding.assumptions} />
      <FindingNotes heading="Evidence" items={finding.evidence} />
      {proposal && onPreviewFixes && (
        <div className={styles.fix}>
          <Wrench size={14} aria-hidden="true" />
          <span>{proposal.description}</span>
          <Button
            size="sm"
            variant="primary"
            onClick={() => onPreviewFixes(`Preview fix: ${finding.ruleId}`, [proposal])}
          >
            Preview fix
          </Button>
        </div>
      )}
      {config?.hasFolder && config.state.kind === "ready" && (
        <div className={styles.ruleActions}>
          <RuleLevelSelect ruleId={finding.ruleId} config={config} />
          <Button
            size="xs"
            disabled={config.saving}
            ariaLabel="Disable rule"
            tooltip="Set the project rule level to Off. Part settings may override it."
            onClick={() => void config.changeLevel(finding.ruleId, "off")}
          >
            Disable rule
          </Button>
        </div>
      )}
      {navigation && (
        <p className={styles.muted} role="status">
          {navigation}
        </p>
      )}
    </section>
  );
}
