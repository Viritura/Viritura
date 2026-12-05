import { Check, X } from "lucide-react";
import { DialogCancelButton, DialogPrimaryButton, DialogTitle } from "@viritura/ui";
import layout from "./mcpReviewDialogLayout.module.css";

interface McpReviewHeaderProps {
  readonly title: string;
  readonly summary: string;
  readonly onAccept: () => void;
  readonly onReject: () => void;
}

export function McpReviewHeader({ title, summary, onAccept, onReject }: McpReviewHeaderProps) {
  return (
    <header className={layout.header}>
      <div>
        <DialogTitle>{title}</DialogTitle>
        <p>{summary}</p>
      </div>
      <div className={layout.actions}>
        <DialogCancelButton onClick={onReject} testId="mcp-proposal-reject">
          <X size={14} /> Reject
        </DialogCancelButton>
        <DialogPrimaryButton onClick={onAccept} testId="mcp-proposal-accept">
          <Check size={14} /> Accept
        </DialogPrimaryButton>
      </div>
    </header>
  );
}
