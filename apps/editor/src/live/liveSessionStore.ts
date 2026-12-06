/**
 * Live-session Zustand store.
 *
 * Owns the lifecycle of an active <c>LiveSession</c> (Y.Doc + WebRTC
 * provider + awareness). State is intentionally narrow — components
 * subscribe to {@link useLiveSessionStore} via selectors so the heavy
 * <c>provider</c> reference never causes re-renders just because awareness
 * states changed.
 */

import { create } from "zustand";
import {
  createHttpSnapshotClient,
  createLiveSession,
  generateRoomId,
  isValidRoomId,
  type CollaboratorIdentity,
  type LiveConnectionDiagnostics,
  type LiveSession,
  type SnapshotClient,
  type VirituraAwarenessState,
} from "@viritura/crdt";
import { getDefaultSignalingUrls, getDefaultSnapshotUrl } from "./liveUrl";

type LiveSessionStatus = "idle" | "starting" | "active" | "stopped";

/** Viewport-derived position: nearest measure to center, plus every visible measure. */
export interface LocalViewportMeasures {
  readonly measureIndex: number;
  readonly visibleMeasureIndices: readonly number[];
  readonly visibleCursorStaffs: readonly {
    measureIndex: number;
    partIndex: number;
    staffIndex: number;
    staffCount: number;
  }[];
}

interface StartLiveParams {
  roomId?: string;
  identity: CollaboratorIdentity;
  scoreId?: string;
  role?: "host" | "guest";
  transport?: "webrtc" | "broadcast-channel";
  signalingUrls?: readonly string[];
}

export interface LiveSessionStoreState {
  /** The active session, or null when no live session is open. */
  session: LiveSession | null;
  /** Current room id (mirror of <c>session.roomId</c> for selector reads). */
  roomId: string | null;
  /** Whether the local client created the room ("host") or joined a link ("guest"). */
  role: "host" | "guest" | null;
  /** Lifecycle status. */
  status: LiveSessionStatus;
  /** Live transport/signaling/snapshot diagnostics for the current session. */
  connection: LiveConnectionDiagnostics | null;
  /** True after a guest was disconnected because the room host left. */
  hostEndedSession: boolean;
  /** Last error message, if any. Cleared on successful (re)start. */
  error: string | null;
  /** Measures in the local score viewport, reported by the active ScoreCanvas while live. */
  localViewport: LocalViewportMeasures | null;

  /**
   * Boot a new live session and join the given room. If a session is
   * already open it is destroyed first. Safe to call multiple times.
   *
   * @param scoreId optional persistence key — when omitted, the session has
   *   no IndexedDB cache (useful when the underlying score has no stable id
   *   yet, e.g. a fresh in-memory score).
   */
  startLive: (params: StartLiveParams) => string;
  /** Re-attempt the most recent live session using the same room and options. */
  retryLive: () => string | null;
  /** Tear down the active session and return to idle. */
  stopLive: (options?: { hostEnded?: boolean }) => void;
  /** Clear the host-ended notice banner. */
  dismissHostEndedNotice: () => void;
  /** Update the local awareness payload (cursor, selection, mode). */
  publishAwareness: (state: VirituraAwarenessState) => void;
}

let unsubConnection: (() => void) | null = null;
let lastStartParams: StartLiveParams | null = null;
let jumpToMeasureHandler: ((measureIndex: number) => void) | null = null;

/** Register the active ScoreCanvas's scroll-to-measure handler for click-to-jump presence. */
export function registerJumpToMeasure(handler: (measureIndex: number) => void): () => void {
  jumpToMeasureHandler = handler;
  return () => {
    if (jumpToMeasureHandler === handler) jumpToMeasureHandler = null;
  };
}

/** Scroll the active score canvas to the given 0-based measure index, if mounted. */
export function jumpToMeasure(measureIndex: number): void {
  jumpToMeasureHandler?.(measureIndex);
}

function sameViewportMeasures(a: LocalViewportMeasures | null, b: LocalViewportMeasures | null): boolean {
  if (a === b) return true;
  if (!a || !b || a.measureIndex !== b.measureIndex) return false;
  const left = a.visibleMeasureIndices;
  const right = b.visibleMeasureIndices;
  if (left.length !== right.length || !left.every((index, i) => index === right[i])) return false;
  const leftStaffs = a.visibleCursorStaffs;
  const rightStaffs = b.visibleCursorStaffs;
  return (
    leftStaffs.length === rightStaffs.length &&
    leftStaffs.every(
      (staff, i) =>
        staff.measureIndex === rightStaffs[i]?.measureIndex &&
        staff.partIndex === rightStaffs[i]?.partIndex &&
        staff.staffIndex === rightStaffs[i]?.staffIndex &&
        staff.staffCount === rightStaffs[i]?.staffCount,
    )
  );
}

/** Record the measures in the local viewport; unchanged reports do not notify subscribers. */
export function reportLocalViewport(next: LocalViewportMeasures | null): void {
  if (sameViewportMeasures(useLiveSessionStore.getState().localViewport, next)) return;
  useLiveSessionStore.setState({ localViewport: next });
}

function buildInitFailureDiagnostics(
  transport: "webrtc" | "broadcast-channel" | undefined,
  message: string,
): LiveConnectionDiagnostics {
  const effectiveTransport = transport ?? "webrtc";
  return {
    phase: "failed",
    transport: effectiveTransport,
    signaling: effectiveTransport === "broadcast-channel" ? "local" : "disconnected",
    snapshot: effectiveTransport === "broadcast-channel" ? "disabled" : "idle",
    remotePeerCount: 0,
    reconnectAttempts: 0,
    failureReason: "session-init-failed",
    lastError: message,
  };
}

export const useLiveSessionStore = create<LiveSessionStoreState>((set, get) => ({
  session: null,
  roomId: null,
  role: null,
  status: "idle",
  connection: null,
  hostEndedSession: false,
  error: null,
  localViewport: null,

  startLive: (params) => {
    const { roomId, identity, scoreId, transport, signalingUrls } = params;
    const role: "host" | "guest" = params.role ?? (roomId ? "guest" : "host");
    if (unsubConnection) {
      unsubConnection();
      unsubConnection = null;
    }
    const existing = get().session;
    if (existing) {
      existing.destroy();
    }
    const effectiveRoomId = roomId && isValidRoomId(roomId) ? roomId : generateRoomId();
    lastStartParams = { ...params, roomId: effectiveRoomId, role };
    const initialAwareness: VirituraAwarenessState = { identity, mode: "normal" };
    // Snapshot sidecar only makes sense for the cross-machine WebRTC
    // transport. Broadcast-channel sessions are same-origin / same-browser
    // and the initial-sync problem doesn't apply (no SCTP cap, and the
    // BroadcastChannel API already carries arbitrarily large messages).
    const snapshot: SnapshotClient | undefined =
      transport === "broadcast-channel" ? undefined : createHttpSnapshotClient(getDefaultSnapshotUrl(effectiveRoomId));
    let session: LiveSession;
    try {
      session = createLiveSession({
        roomId: effectiveRoomId,
        scoreId,
        role,
        initialAwareness,
        transport,
        // Caller-supplied list wins (set by LiveSessionProvider when the
        // URL has a `?live-signaling=` override); otherwise fall back to
        // the API-hosted relay. The public free Yjs signaling servers
        // are all dead, so we never want createLiveSession's own
        // package-level default to be reached in prod.
        signalingUrls: signalingUrls ?? getDefaultSignalingUrls(),
        snapshot,
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      set({
        session: null,
        roomId: effectiveRoomId,
        role,
        status: "idle",
        connection: buildInitFailureDiagnostics(transport, message),
        error: message,
      });
      throw err;
    }
    unsubConnection = session.onConnectionChange((next) => {
      if (get().session !== session) return;
      set({ connection: next, error: next.lastError });
    });
    const initialConnection = session.getConnectionDiagnostics();
    set({
      session,
      roomId: effectiveRoomId,
      role,
      status: "active",
      connection: initialConnection,
      hostEndedSession: false,
      error: initialConnection.lastError,
    });
    return effectiveRoomId;
  },

  retryLive: () => {
    if (!lastStartParams) return null;
    return get().startLive(lastStartParams);
  },

  stopLive: (options) => {
    if (unsubConnection) {
      unsubConnection();
      unsubConnection = null;
    }
    const existing = get().session;
    if (existing) existing.destroy();
    lastStartParams = null;
    set({
      session: null,
      roomId: null,
      role: null,
      status: "stopped",
      connection: null,
      hostEndedSession: options?.hostEnded === true,
      error: null,
    });
  },

  dismissHostEndedNotice: () => {
    set({ hostEndedSession: false });
  },

  publishAwareness: (state) => {
    const existing = get().session;
    if (!existing) return;
    existing.setLocalAwareness(state);
  },
}));
