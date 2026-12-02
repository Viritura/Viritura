import { Dialog } from "@viritura/ui";
import type { McpProposal } from "./sessionStore";
import { McpReviewHeader } from "./McpReviewHeader";
import styles from "./McpPatchReviewDialog.module.css";
import layout from "./mcpReviewDialogLayout.module.css";

interface McpPatchReviewDialogProps {
  readonly proposal: McpProposal;
  readonly onAccept: () => void;
  readonly onReject: () => void;
}

/** Bounded review surface for scores too large for a whole-document Monaco diff. */
export function McpPatchReviewDialog({ proposal, onAccept, onReject }: McpPatchReviewDialogProps) {
  return (
    <Dialog open onClose={onReject} size="wide" dismissOnOutsideClick={false}>
      <div className={layout.root} data-testid="mcp-patch-review">
        <McpReviewHeader
          title="Review MCP score changes"
          summary={proposal.summary}
          onAccept={onAccept}
          onReject={onReject}
        />
        <p className={layout.explanation}>
          This score is too large for a responsive whole-document diff. Review the exact typed patches below. Nothing
          changes until Accept is selected.
        </p>
        <pre className={styles.patches}>{JSON.stringify(proposal.patches, null, 2)}</pre>
        <footer className={styles.footer}>
          {proposal.patches.length} typed score patch{proposal.patches.length === 1 ? "" : "es"}
        </footer>
      </div>
    </Dialog>
  );
}
