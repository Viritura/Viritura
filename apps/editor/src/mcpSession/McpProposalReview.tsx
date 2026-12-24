import { useCallback } from "react";
import { toast } from "sonner";
import { ScoreReviewDialog } from "../components/scoreComparison";
import { useDocumentStoreApi } from "../store/DocumentContext";
import { useMcpSessionStore } from "./sessionStore";
import { acceptMcpProposal } from "./proposalAcceptance";

/** Displays the oldest pending MCP proposal and commits it only after approval. */
export function McpProposalReview() {
  const documentStore = useDocumentStoreApi();
  const proposals = useMcpSessionStore((state) => state.proposals);
  const proposal = Object.values(proposals).find((candidate) => candidate.status === "pending");

  const reject = useCallback(() => {
    if (!proposal) return;
    useMcpSessionStore.getState().setProposalStatus(proposal.id, "rejected");
    toast.info("MCP proposal rejected");
  }, [proposal]);

  const accept = useCallback(() => {
    if (!proposal) return;
    try {
      acceptMcpProposal(documentStore, proposal);
      toast.success("MCP proposal applied");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "The proposal could not be applied.");
    }
  }, [documentStore, proposal]);

  if (!proposal) return null;
  const metrics = proposal.document?.diff.metrics
    .filter((metric) => metric.delta !== 0)
    .map((metric) => `${metric.label}: ${metric.before} to ${metric.after}.`);
  return (
    <ScoreReviewDialog
      key={proposal.id}
      title={proposal.document ? "Review whole-score proposal" : "Review proposed score changes"}
      summary={proposal.summary}
      change={proposal.comparison}
      changeDetails={metrics}
      onAccept={accept}
      onReject={reject}
    />
  );
}
