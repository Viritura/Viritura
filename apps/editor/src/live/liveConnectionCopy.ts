/**
 * Pure presentation helpers for LivePanel connection states and diagnostics.
 */

import type { LiveConnectionDiagnostics, LiveConnectionPhase, LiveFailureReason } from "@viritura/crdt";

export interface PhaseCopy {
  readonly heading: string;
  readonly subline: string;
}

export function describeConnectionPhase(
  phase: LiveConnectionPhase,
  role: "host" | "guest",
  remotePeerCount: number,
  reconnectAttempts = 0,
): PhaseCopy {
  switch (phase) {
    case "connecting":
      return {
        heading: "Connecting",
        subline: role === "guest" ? "Joining live session" : "Starting live session",
      };
    case "waiting":
      return role === "guest"
        ? {
            heading: "Waiting for host",
            subline: "Connected to relay",
          }
        : {
            heading: "Live",
            subline: "Anyone with this link can edit",
          };
    case "connected":
      return {
        heading: `Live · ${remotePeerCount} connected`,
        subline: "",
      };
    case "reconnecting":
      return {
        heading: "Reconnecting",
        subline: reconnectAttempts > 0 ? `Attempt ${reconnectAttempts} · local edits are kept` : "Local edits are kept",
      };
    case "failed":
      return {
        heading: "Connection failed",
        subline: "",
      };
  }
}

export function describeFailureReason(
  reason: LiveFailureReason | null,
  fallbackError: string | null,
): {
  readonly title: string;
  readonly detail: string;
} {
  switch (reason) {
    case "signaling-unreachable":
      return {
        title: "Relay unreachable",
        detail: "Check your connection and retry",
      };
    case "host-not-found":
      return {
        title: "Host not found",
        detail: "The session may have ended or expired",
      };
    case "peer-connection-failed":
      return {
        title: "Peer connection blocked",
        detail: "A firewall or network policy blocked direct sync",
      };
    case "session-init-failed":
      return {
        title: "Could not start session",
        detail: fallbackError ?? "Try starting the session again",
      };
    default:
      return {
        title: "Connection lost",
        detail: fallbackError ?? "Retry to reconnect",
      };
  }
}

export function formatDiagnosticsRows(
  connection: LiveConnectionDiagnostics,
): ReadonlyArray<{ readonly label: string; readonly value: string }> {
  const transportLabel =
    connection.transport === "webrtc"
      ? "WebRTC P2P"
      : connection.transport === "broadcast-channel"
        ? "BroadcastChannel"
        : "Solo";
  return [
    { label: "Phase", value: connection.phase },
    { label: "Transport", value: transportLabel },
    { label: "Signaling", value: connection.signaling },
    { label: "Snapshot", value: connection.snapshot },
    { label: "Remote peers", value: String(connection.remotePeerCount) },
    { label: "Reconnects", value: String(connection.reconnectAttempts) },
  ];
}
