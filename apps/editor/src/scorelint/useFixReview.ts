import { useState } from "react";
import { toast } from "sonner";
import type { Score } from "@viritura/core";
import { useDocumentStoreApi } from "../store/DocumentContext";
import { buildFixCommit, type FixCommit } from "./fixCommit";
import { inProposalOrder, type FixProposal } from "./proposals";

export interface FixReview {
  title: string;
  summary: string;
  details: string[];
  analyzed: Score;
  documentGeneration: number;
  configJson: string | undefined;
  commit: FixCommit;
}

interface AnalyzedSnapshot {
  score: Score | null;
  documentGeneration: number;
  configJson?: string;
  wire: unknown;
  /** Every proposal for the snapshot, in Scorelint's order; any subset is applied in this order. */
  order?: readonly FixProposal[];
}

export const STALE_FIX_MESSAGE =
  "The score or its Scorelint settings changed after these fixes were proposed. Preview the fix again from the updated findings.";

function describe(proposals: readonly FixProposal[]): string[] {
  const counts = Map.groupBy(proposals, (proposal) => proposal.description);
  return [...counts].map(([description, items]) =>
    items.length === 1 ? description : `${description} (${items.length})`,
  );
}

/**
 * Review state for Scorelint fix proposals. Nothing is applied until Accept,
 * and Accept commits one measure-scoped edit (one undo step) only while the
 * score is still the exact snapshot the proposals were made for.
 */
export function useFixReview(snapshot: AnalyzedSnapshot) {
  const store = useDocumentStoreApi();
  const [review, setReview] = useState<FixReview>();

  function isStale(target: FixReview): boolean {
    const latest = store.getState();
    return (
      (latest.workingScore ?? latest.score) !== target.analyzed ||
      latest.documentGeneration !== target.documentGeneration
    );
  }

  function preview(title: string, chosen: readonly FixProposal[]): void {
    const { score, documentGeneration, wire, order } = snapshot;
    if (!score || !chosen.length) return;
    const proposals = order ? inProposalOrder(chosen, order) : chosen;
    try {
      const commit = buildFixCommit(score, wire, proposals);
      const rules = new Set(proposals.map(({ ruleId }) => ruleId));
      const summary =
        proposals.length === 1
          ? proposals[0]!.message
          : `${proposals.length} proposed fixes${rules.size === 1 ? ` for ${proposals[0]!.ruleId}` : ""}. Accepting applies them as one edit.`;
      setReview({
        title,
        summary,
        details: describe(proposals),
        analyzed: score,
        documentGeneration,
        configJson: snapshot.configJson,
        commit,
      });
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Scorelint's fix could not be prepared.");
    }
  }

  function accept(): void {
    if (!review || review.configJson !== snapshot.configJson || isStale(review)) return;
    store.getState().commitPatches(review.commit.patches, review.commit.affectedMeasures);
    setReview(undefined);
  }

  const stale =
    review !== undefined &&
    (review.analyzed !== snapshot.score ||
      review.documentGeneration !== snapshot.documentGeneration ||
      review.configJson !== snapshot.configJson);
  return { review, stale, preview, accept, reject: () => setReview(undefined) };
}
