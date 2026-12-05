import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { TooltipPrimitives } from "@viritura/ui";
import { slotForIndex, type LiveConnectionDiagnostics } from "@viritura/crdt";
import { CollaboratorPresenceList, type CollaboratorRowModel } from "./CollaboratorPresenceList";
import { LivePanelView, type LivePanelViewProps } from "./LivePanelView";

function renderPanel(props: LivePanelViewProps) {
  return render(
    <TooltipPrimitives.Provider>
      <LivePanelView {...props} />
    </TooltipPrimitives.Provider>,
  );
}

const BASE_PROPS = {
  active: true,
  roomId: "abcdefgh23456789",
  role: "host" as const,
  readOnlyReason: null,
  shareUrl: "https://app.viritura.com/#live=abcdefgh23456789",
  onStart: vi.fn(),
  onCopy: vi.fn(),
  onRetry: vi.fn(),
  onLeave: vi.fn(),
};

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("LivePanelView connection states", () => {
  it("renders idle start state when inactive", () => {
    renderPanel({ ...BASE_PROPS, active: false, roomId: null, connection: null, shareUrl: null });
    expect(screen.getByRole("button", { name: "Start live session" })).toBeTruthy();
  });

  it("renders connecting state with Cancel button and diagnostics disclosure", () => {
    const connection: LiveConnectionDiagnostics = {
      phase: "connecting",
      transport: "webrtc",
      signaling: "connecting",
      snapshot: "loading",
      remotePeerCount: 0,
      reconnectAttempts: 0,
      failureReason: null,
      lastError: null,
    };
    renderPanel({ ...BASE_PROPS, connection, diagnosticsDefaultOpen: true });
    expect(screen.getByText("Connecting")).toBeTruthy();
    expect(screen.getByText("WebRTC P2P")).toBeTruthy();
    expect(screen.getByText("loading")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Cancel" })).toBeTruthy();
  });

  it("renders connected state with inline copy button and Leave action", () => {
    const onCopy = vi.fn();
    const connection: LiveConnectionDiagnostics = {
      phase: "connected",
      transport: "webrtc",
      signaling: "connected",
      snapshot: "loaded",
      remotePeerCount: 1,
      reconnectAttempts: 0,
      failureReason: null,
      lastError: null,
    };
    renderPanel({ ...BASE_PROPS, connection, onCopy });
    expect(screen.getByText("Live · 1 connected")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Copy link" }));
    expect(onCopy).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("button", { name: "Leave" })).toBeTruthy();
  });

  it("renders reconnecting status with attempt count", () => {
    const connection: LiveConnectionDiagnostics = {
      phase: "reconnecting",
      transport: "webrtc",
      signaling: "disconnected",
      snapshot: "loaded",
      remotePeerCount: 0,
      reconnectAttempts: 3,
      failureReason: null,
      lastError: null,
    };
    renderPanel({ ...BASE_PROPS, connection });
    expect(screen.getByText("Reconnecting")).toBeTruthy();
    expect(screen.getByText(/Attempt 3/i)).toBeTruthy();
  });

  it("renders failure alert with working Retry button", () => {
    const onRetry = vi.fn();
    const connection: LiveConnectionDiagnostics = {
      phase: "failed",
      transport: "webrtc",
      signaling: "disconnected",
      snapshot: "failed",
      remotePeerCount: 0,
      reconnectAttempts: 4,
      failureReason: "signaling-unreachable",
      lastError: "Unable to reach the live-collaboration signaling server.",
    };
    renderPanel({ ...BASE_PROPS, connection, onRetry });
    expect(screen.getByRole("alert")).toBeTruthy();
    expect(screen.getByText("Relay unreachable")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Dismiss" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it("renders host-not-found alert for guests", () => {
    const connection: LiveConnectionDiagnostics = {
      phase: "failed",
      transport: "webrtc",
      signaling: "connected",
      snapshot: "empty",
      remotePeerCount: 0,
      reconnectAttempts: 0,
      failureReason: "host-not-found",
      lastError: "No active host was found for this live link.",
    };
    renderPanel({ ...BASE_PROPS, role: "guest", connection });
    expect(screen.getByText("Host not found")).toBeTruthy();
  });

  it("renders host-ended recovery state with Dismiss action", () => {
    const onDismissHostEnded = vi.fn();
    renderPanel({
      ...BASE_PROPS,
      active: false,
      roomId: null,
      connection: null,
      shareUrl: null,
      hostEndedSession: true,
      onDismissHostEnded,
    });
    expect(screen.getByText("Session ended")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Dismiss" }));
    expect(onDismissHostEnded).toHaveBeenCalledTimes(1);
  });
});

describe("CollaboratorPresenceList", () => {
  it("renders anonymous Bravura glyph name and supports inline guest rename", () => {
    const onRenameSelf = vi.fn();
    const rows: CollaboratorRowModel[] = [
      {
        key: "self-1",
        userId: "u-1",
        displayName: "Guest",
        isSelf: true,
        isHost: false,
        isGuest: true,
        isAnonymous: true,
        slot: slotForIndex(2),
      },
    ];
    render(
      <TooltipPrimitives.Provider>
        <CollaboratorPresenceList rows={rows} onRenameSelf={onRenameSelf} />
      </TooltipPrimitives.Provider>,
    );
    expect(screen.getByText("Fermata (you)")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /Edit display name/i }));
    const input = screen.getByRole("textbox", { name: "Edit display name" });
    fireEvent.change(input, { target: { value: "Clara" } });
    fireEvent.submit(input.closest("form")!);
    expect(onRenameSelf).toHaveBeenCalledWith("Clara");
  });

  it("jumps to a remote collaborator's measure when clicking their avatar", () => {
    const onJumpToMeasure = vi.fn();
    const rows: CollaboratorRowModel[] = [
      {
        key: "peer-2",
        userId: "u-2",
        displayName: "Bob",
        isSelf: false,
        isHost: false,
        isGuest: true,
        isAnonymous: false,
        slot: slotForIndex(1),
        locationLabel: "m12·b2",
        cursorMeasureIndex: 11,
      },
    ];
    render(
      <TooltipPrimitives.Provider>
        <CollaboratorPresenceList rows={rows} onJumpToMeasure={onJumpToMeasure} />
      </TooltipPrimitives.Provider>,
    );
    fireEvent.click(screen.getByRole("button", { name: "Jump to Bob" }));
    expect(onJumpToMeasure).toHaveBeenCalledWith(11);
  });
});
