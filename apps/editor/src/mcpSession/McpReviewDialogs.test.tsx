import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { McpDocumentReviewDialog } from "./McpDocumentReviewDialog";
import { McpPatchReviewDialog } from "./McpPatchReviewDialog";
import type { McpProposal } from "./sessionStore";

afterEach(cleanup);

const proposal: McpProposal = {
  id: "proposal",
  summary: "Review this change",
  patches: [],
  originalMnx: "",
  proposedMnx: null,
  status: "pending",
};

describe("MCP review dialogs", () => {
  it.each([
    ["document", McpDocumentReviewDialog, "Review whole-document MCP change"],
    ["patch", McpPatchReviewDialog, "Review MCP score changes"],
  ] as const)("preserves the %s review header and actions", (_name, Component, title) => {
    const accept = vi.fn();
    const reject = vi.fn();
    render(<Component proposal={proposal} onAccept={accept} onReject={reject} />);
    expect(screen.getByText(title)).toBeTruthy();
    expect(screen.getByText(proposal.summary)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Accept" }));
    fireEvent.click(screen.getByRole("button", { name: "Reject" }));
    expect(accept).toHaveBeenCalledOnce();
    expect(reject).toHaveBeenCalled();
  });
});
