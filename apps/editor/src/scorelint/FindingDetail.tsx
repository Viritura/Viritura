import { Button } from "@viritura/ui";
import { Wrench } from "lucide-react";
import type { Score } from "@viritura/core";
import type { ScoreIssue } from "./anchors";
import type { FixProposal } from "./proposals";
import { precisionLabel } from "./issueGroups";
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

/**
 * What a selected finding adds beyond its row and group heading, which already show
 * its severity, rule, part, measure and message. Renders nothing when there is nothing more.
 */
export function FindingDetail({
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
  const precision = precisionLabel(issue, score);
  const fix = proposal && onPreviewFixes ? { proposal, onPreviewFixes } : undefined;
  if (
    !precision &&
    !finding.excerpt &&
    !finding.assumptions?.length &&
    !finding.evidence?.length &&
    !fix &&
    !navigation
  )
    return null;
  return (
    <section className={styles.detail} aria-label="Finding details">
      {precision && <p className={styles.muted}>{precision}</p>}
      {finding.excerpt && (
        <p>
          <span className={styles.muted}>Passage:</span> {finding.excerpt}
        </p>
      )}
      <FindingNotes heading="Assumptions" items={finding.assumptions} />
      <FindingNotes heading="Evidence" items={finding.evidence} />
      {fix && (
        <div className={styles.fix}>
          <Wrench size={14} aria-hidden="true" />
          <span>{fix.proposal.description}</span>
          <Button
            size="sm"
            variant="primary"
            onClick={() => fix.onPreviewFixes(`Preview fix: ${finding.ruleId}`, [fix.proposal])}
          >
            Preview fix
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
