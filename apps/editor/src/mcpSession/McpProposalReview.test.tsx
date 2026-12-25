import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { parseMnx } from "@viritura/format";
import { TooltipPrimitives } from "@viritura/ui";
import { createDocumentStore } from "../store/documentStore";
import { useDocumentStoreApi } from "../store/DocumentContext";
import { McpProposalReview } from "./McpProposalReview";
import { useMcpSessionStore, type McpProposal } from "./sessionStore";

vi.mock("../store/DocumentContext", () => ({ useDocumentStoreApi: vi.fn() }));
vi.mock("../hooks/useDiffEngine", () => ({
  useDiffEngine: () => ({ wasmReady: false, viewport: { zoom: 1 } }),
}));

const MNX = '{"mnx":{"version":1},"global":{"measures":[{}]},"parts":[]}';
const PROPOSED = '{"mnx":{"version":1},"global":{"measures":[{},{}]},"parts":[]}';
let documentStore: ReturnType<typeof createDocumentStore>;

beforeEach(() => {
  useMcpSessionStore.setState(useMcpSessionStore.getInitialState());
  documentStore = createDocumentStore();
  documentStore.getState().commitDocument(MNX);
  vi.mocked(useDocumentStoreApi).mockReturnValue(documentStore);
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

function stage(mode: "patch" | "document" | "repair") {
  const proposal: McpProposal = {
    id: "proposal-1",
    summary: "Test change",
    comparison: {
      current: documentStore.getState().workingScore!,
      proposed: parseMnx(JSON.parse(PROPOSED)),
    },
    originalRevision: documentStore.getState().scoreRevision,
    patches: [],
    status: "pending",
    ...(mode === "document" ? { document: { proposedMnx: PROPOSED, diff: { metrics: [] } } } : {}),
    ...(mode === "repair" ? { repairMnx: PROPOSED } : {}),
  };
  useMcpSessionStore.getState().addProposal(proposal);
}

function renderProposal() {
  render(
    <TooltipPrimitives.Provider>
      <McpProposalReview />
    </TooltipPrimitives.Provider>,
  );
}

describe.each(["patch", "document", "repair"] as const)("%s MCP proposal review", (mode) => {
  it("ignores outside clicks without rejecting, then allows explicit rejection", async () => {
    const user = userEvent.setup();
    stage(mode);
    renderProposal();

    const overlay = document.querySelector<HTMLElement>("[data-dialog-overlay]")!;
    await user.click(overlay);

    expect(screen.getByRole("dialog")).toBeTruthy();
    expect(screen.getByRole("group", { name: "Before score" })).toBeTruthy();
    expect(screen.getByRole("group", { name: "After score" })).toBeTruthy();
    expect(useMcpSessionStore.getState().proposals["proposal-1"]?.status).toBe("pending");
    await user.click(screen.getByRole("button", { name: "Reject" }));
    expect(useMcpSessionStore.getState().proposals["proposal-1"]?.status).toBe("rejected");
  });

  it("places Reject before Accept in the dialog footer, outside the excerpt toolbar", () => {
    stage(mode);
    renderProposal();

    const reject = screen.getByRole("button", { name: "Reject" });
    const accept = screen.getByRole("button", { name: "Accept" });
    expect(reject.parentElement).toBe(accept.parentElement);
    expect(reject.compareDocumentPosition(accept) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.getByRole("dialog").lastElementChild).toBe(accept.parentElement);
    expect(screen.queryByRole("toolbar")?.contains(accept) ?? false).toBe(false);
  });

  it("retains Escape as explicit rejection", async () => {
    const user = userEvent.setup();
    stage(mode);
    renderProposal();

    await user.keyboard("{Escape}");

    expect(useMcpSessionStore.getState().proposals["proposal-1"]?.status).toBe("rejected");
  });

  it("accepts once through the normal commit path", async () => {
    const user = userEvent.setup();
    const commit = vi.spyOn(documentStore.getState(), mode === "patch" ? "commitPatches" : "commitDocument");
    stage(mode);
    renderProposal();

    await user.click(screen.getByRole("button", { name: "Accept" }));

    expect(useMcpSessionStore.getState().proposals["proposal-1"]?.status).toBe("accepted");
    expect(commit).toHaveBeenCalledTimes(1);
  });

  it("refuses stale proposals without committing", async () => {
    const user = userEvent.setup();
    stage(mode);
    documentStore.getState().commitDocument(PROPOSED);
    const commit = vi.spyOn(documentStore.getState(), mode === "patch" ? "commitPatches" : "commitDocument");
    renderProposal();

    await user.click(screen.getByRole("button", { name: "Accept" }));

    expect(useMcpSessionStore.getState().proposals["proposal-1"]?.status).toBe("stale");
    expect(commit).not.toHaveBeenCalled();
  });
});

it("navigates distant changes without accepting the proposal", async () => {
  const user = userEvent.setup();
  const current = {
    mnx: { version: 1 },
    global: { measures: Array.from({ length: 60 }, () => ({})) },
    parts: [],
  };
  const after = structuredClone(current);
  after.global.measures[11] = { time: { count: 3, unit: 4 } };
  after.global.measures[37] = { time: { count: 4, unit: 4 } };
  useMcpSessionStore.getState().addProposal({
    id: "proposal-2",
    summary: "Change two time signatures",
    comparison: { current, proposed: after },
    originalRevision: documentStore.getState().scoreRevision,
    patches: [],
    status: "pending",
  });
  renderProposal();

  // The measure ranges sit in the summary, so the toolbar holds only view controls.
  const toolbar = screen.getByRole("toolbar", { name: "Excerpt view" });
  expect(toolbar.textContent).not.toContain("Measures");
  expect(screen.getByText("2 changed measures · Before Measures 11–13 · After Measures 11–13")).toBeTruthy();
  await user.click(screen.getByRole("button", { name: "Next excerpt" }));
  expect(screen.getByText("2 changed measures · Before Measures 37–39 · After Measures 37–39")).toBeTruthy();
  expect(useMcpSessionStore.getState().proposals["proposal-2"]?.status).toBe("pending");
});
