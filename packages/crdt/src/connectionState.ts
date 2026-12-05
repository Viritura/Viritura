/**
 * Live-collaboration connection state model and pure phase derivation.
 *
 * Tracks the real-time lifecycle of a {@link LiveSession}: signaling WebSocket
 * reachability, HTTPS snapshot bootstrap status, remote peer count, reconnect
 * attempts, and explicit failure reasons so the editor UI can surface
 * connecting / waiting / connected / reconnecting / failed states accurately.
 */

export type LiveConnectionPhase = "connecting" | "waiting" | "connected" | "reconnecting" | "failed";

export type LiveTransportKind = "webrtc" | "broadcast-channel" | "solo";

export type SignalingStatus = "connecting" | "connected" | "disconnected" | "local";

export type SnapshotStatus = "idle" | "loading" | "loaded" | "empty" | "failed" | "disabled";

export type LiveFailureReason =
  "signaling-unreachable" | "host-not-found" | "peer-connection-failed" | "session-init-failed";

export interface LiveConnectionDiagnostics {
  readonly phase: LiveConnectionPhase;
  readonly transport: LiveTransportKind;
  readonly signaling: SignalingStatus;
  readonly snapshot: SnapshotStatus;
  readonly remotePeerCount: number;
  readonly reconnectAttempts: number;
  readonly failureReason: LiveFailureReason | null;
  readonly lastError: string | null;
}

export interface ConnectionPhaseInput {
  readonly transport: LiveTransportKind;
  readonly signaling: SignalingStatus;
  readonly snapshot: SnapshotStatus;
  readonly remotePeerCount: number;
  readonly hasEverConnectedSignaling: boolean;
  readonly failureReason: LiveFailureReason | null;
}

/**
 * Pure state-machine mapping from raw transport/snapshot/peer signals to the
 * single user-facing {@link LiveConnectionPhase}.
 */
export function deriveConnectionPhase(input: ConnectionPhaseInput): LiveConnectionPhase {
  if (input.failureReason !== null) {
    return "failed";
  }

  if (input.transport === "solo") {
    return "waiting";
  }

  if (input.transport === "broadcast-channel") {
    return input.remotePeerCount > 0 ? "connected" : "waiting";
  }

  // WebRTC transport
  if (input.signaling === "disconnected" || input.signaling === "connecting") {
    return input.hasEverConnectedSignaling ? "reconnecting" : "connecting";
  }

  // Signaling is connected
  if (input.remotePeerCount > 0) {
    return "connected";
  }

  if (input.snapshot === "loading") {
    return "connecting";
  }

  return "waiting";
}

export interface ConnectionTrackerOptions {
  readonly transport: LiveTransportKind;
  readonly role: "host" | "guest";
  readonly initialSnapshot: SnapshotStatus;
  readonly signalingTimeoutMs: number;
  readonly guestJoinTimeoutMs: number;
  readonly hasBridgeContent: () => boolean;
}

export interface ConnectionTracker {
  getDiagnostics(): LiveConnectionDiagnostics;
  onChange(listener: (state: LiveConnectionDiagnostics) => void): () => void;
  setSignaling(status: SignalingStatus, reconnectAttempts: number): void;
  setRemotePeerCount(count: number): void;
  setSnapshot(status: SnapshotStatus, errorMessage?: string | null): void;
  noteRemoteContent(): void;
  destroy(): void;
}

/**
 * Stateful tracker that manages signaling/guest-join timers and emits
 * deduplicated {@link LiveConnectionDiagnostics} updates for a LiveSession.
 */
export function createConnectionTracker(options: ConnectionTrackerOptions): ConnectionTracker {
  let signaling: SignalingStatus = options.transport === "webrtc" ? "connecting" : "local";
  let snapshot: SnapshotStatus = options.initialSnapshot;
  let remotePeerCount = 0;
  let reconnectAttempts = 0;
  let hasEverConnectedSignaling = false;
  let failureReason: LiveFailureReason | null = null;
  let lastError: string | null = null;
  let destroyed = false;

  const listeners = new Set<(state: LiveConnectionDiagnostics) => void>();
  let signalingTimer: ReturnType<typeof setTimeout> | null = null;
  let guestJoinTimer: ReturnType<typeof setTimeout> | null = null;

  const build = (): LiveConnectionDiagnostics => ({
    phase: deriveConnectionPhase({
      transport: options.transport,
      signaling,
      snapshot,
      remotePeerCount,
      hasEverConnectedSignaling,
      failureReason,
    }),
    transport: options.transport,
    signaling,
    snapshot,
    remotePeerCount,
    reconnectAttempts,
    failureReason,
    lastError,
  });

  let current = build();

  const emit = (): void => {
    if (destroyed) return;
    const next = build();
    if (
      next.phase === current.phase &&
      next.signaling === current.signaling &&
      next.snapshot === current.snapshot &&
      next.remotePeerCount === current.remotePeerCount &&
      next.reconnectAttempts === current.reconnectAttempts &&
      next.failureReason === current.failureReason &&
      next.lastError === current.lastError
    ) {
      return;
    }
    current = next;
    for (const listener of listeners) listener(next);
  };

  const clearTimers = (): void => {
    if (signalingTimer !== null) {
      clearTimeout(signalingTimer);
      signalingTimer = null;
    }
    if (guestJoinTimer !== null) {
      clearTimeout(guestJoinTimer);
      guestJoinTimer = null;
    }
  };

  const armSignalingTimer = (): void => {
    if (options.transport !== "webrtc" || signalingTimer !== null || destroyed) return;
    signalingTimer = setTimeout(() => {
      signalingTimer = null;
      if (destroyed || signaling === "connected") return;
      failureReason = "signaling-unreachable";
      lastError = "Unable to reach the live-collaboration signaling server.";
      emit();
    }, options.signalingTimeoutMs);
  };

  const maybeArmGuestJoinTimer = (): void => {
    if (options.role !== "guest" || destroyed || guestJoinTimer !== null) return;
    if (remotePeerCount > 0 || options.hasBridgeContent()) return;
    if (options.transport === "webrtc" && signaling !== "connected") return;
    if (snapshot === "loading") return;
    guestJoinTimer = setTimeout(() => {
      guestJoinTimer = null;
      if (destroyed || remotePeerCount > 0 || options.hasBridgeContent()) return;
      failureReason = "host-not-found";
      lastError = "No active host was found for this live link.";
      emit();
    }, options.guestJoinTimeoutMs);
  };

  if (options.initialSnapshot === "disabled") {
    maybeArmGuestJoinTimer();
  }

  return {
    getDiagnostics: () => current,
    onChange: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    setSignaling: (nextStatus, nextAttempts) => {
      if (destroyed) return;
      signaling = nextStatus;
      reconnectAttempts = nextAttempts;
      if (nextStatus === "connected") {
        hasEverConnectedSignaling = true;
        if (signalingTimer !== null) {
          clearTimeout(signalingTimer);
          signalingTimer = null;
        }
        if (failureReason === "signaling-unreachable") {
          failureReason = null;
          lastError = null;
        }
        maybeArmGuestJoinTimer();
      } else {
        armSignalingTimer();
      }
      emit();
    },
    setRemotePeerCount: (count) => {
      if (destroyed) return;
      remotePeerCount = count;
      if (count > 0) {
        if (guestJoinTimer !== null) {
          clearTimeout(guestJoinTimer);
          guestJoinTimer = null;
        }
        if (failureReason === "host-not-found") {
          failureReason = null;
          lastError = null;
        }
      } else {
        maybeArmGuestJoinTimer();
      }
      emit();
    },
    setSnapshot: (nextStatus, errorMessage) => {
      if (destroyed) return;
      snapshot = nextStatus;
      if (errorMessage !== undefined) lastError = errorMessage;
      if (nextStatus === "loaded") {
        if (guestJoinTimer !== null) {
          clearTimeout(guestJoinTimer);
          guestJoinTimer = null;
        }
      } else {
        maybeArmGuestJoinTimer();
      }
      emit();
    },
    noteRemoteContent: () => {
      if (destroyed) return;
      if (guestJoinTimer !== null) {
        clearTimeout(guestJoinTimer);
        guestJoinTimer = null;
      }
      if (failureReason === "host-not-found") {
        failureReason = null;
        lastError = null;
        emit();
      }
    },
    destroy: () => {
      destroyed = true;
      clearTimers();
      listeners.clear();
    },
  };
}
