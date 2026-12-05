import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as Y from "yjs";
import {
  assignCollaboratorSlots,
  createLiveSession,
  deriveConnectionPhase,
  isDefaultGuestName,
  type CollaboratorIdentity,
  type SnapshotClient,
} from "../index";

const IDENTITY: CollaboratorIdentity = {
  userId: "user-1",
  displayName: "Alice",
  color: "#2b9a5b",
  isGuest: false,
  avatarUrl: null,
};

describe("deriveConnectionPhase", () => {
  it("returns failed whenever failureReason is set", () => {
    expect(
      deriveConnectionPhase({
        transport: "webrtc",
        signaling: "connected",
        snapshot: "loaded",
        remotePeerCount: 1,
        hasEverConnectedSignaling: true,
        failureReason: "signaling-unreachable",
      }),
    ).toBe("failed");
  });

  it("distinguishes initial connecting from reconnecting on WebRTC", () => {
    expect(
      deriveConnectionPhase({
        transport: "webrtc",
        signaling: "connecting",
        snapshot: "loading",
        remotePeerCount: 0,
        hasEverConnectedSignaling: false,
        failureReason: null,
      }),
    ).toBe("connecting");

    expect(
      deriveConnectionPhase({
        transport: "webrtc",
        signaling: "disconnected",
        snapshot: "loaded",
        remotePeerCount: 0,
        hasEverConnectedSignaling: true,
        failureReason: null,
      }),
    ).toBe("reconnecting");
  });

  it("moves from connecting to waiting to connected on WebRTC", () => {
    expect(
      deriveConnectionPhase({
        transport: "webrtc",
        signaling: "connected",
        snapshot: "loading",
        remotePeerCount: 0,
        hasEverConnectedSignaling: true,
        failureReason: null,
      }),
    ).toBe("connecting");

    expect(
      deriveConnectionPhase({
        transport: "webrtc",
        signaling: "connected",
        snapshot: "empty",
        remotePeerCount: 0,
        hasEverConnectedSignaling: true,
        failureReason: null,
      }),
    ).toBe("waiting");

    expect(
      deriveConnectionPhase({
        transport: "webrtc",
        signaling: "connected",
        snapshot: "empty",
        remotePeerCount: 2,
        hasEverConnectedSignaling: true,
        failureReason: null,
      }),
    ).toBe("connected");
  });

  it("handles broadcast-channel transport based on remotePeerCount", () => {
    expect(
      deriveConnectionPhase({
        transport: "broadcast-channel",
        signaling: "local",
        snapshot: "disabled",
        remotePeerCount: 0,
        hasEverConnectedSignaling: false,
        failureReason: null,
      }),
    ).toBe("waiting");

    expect(
      deriveConnectionPhase({
        transport: "broadcast-channel",
        signaling: "local",
        snapshot: "disabled",
        remotePeerCount: 1,
        hasEverConnectedSignaling: false,
        failureReason: null,
      }),
    ).toBe("connected");
  });
});

describe("createLiveSession connection diagnostics", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("reports waiting then transitions to host-not-found for a guest when no host arrives", async () => {
    const session = createLiveSession({
      roomId: "abcdefgh23456789",
      role: "guest",
      transport: "broadcast-channel",
      initialAwareness: { identity: IDENTITY, mode: "normal" },
      guestJoinTimeoutMs: 500,
    });

    try {
      expect(session.getConnectionDiagnostics()).toMatchObject({
        phase: "waiting",
        transport: "broadcast-channel",
        signaling: "local",
        snapshot: "disabled",
        remotePeerCount: 0,
        failureReason: null,
      });

      const phases: string[] = [];
      session.onConnectionChange((next) => phases.push(next.phase));

      await vi.advanceTimersByTimeAsync(500);

      expect(session.getConnectionDiagnostics()).toMatchObject({
        phase: "failed",
        failureReason: "host-not-found",
      });
      expect(phases).toContain("failed");
    } finally {
      session.destroy();
    }
  });

  it("records snapshot loaded status and cancels guest timeout when snapshot delivers content", async () => {
    const seedDoc = new Y.Doc();
    seedDoc.getMap("mnx").set("version", 1);
    const update = Y.encodeStateAsUpdate(seedDoc);
    seedDoc.destroy();

    const snapshot: SnapshotClient = {
      fetch: vi.fn(async () => update),
      upload: vi.fn(async () => undefined),
    };

    const session = createLiveSession({
      roomId: "abcdefgh23456789",
      role: "guest",
      transport: "broadcast-channel",
      snapshot,
      initialAwareness: { identity: IDENTITY, mode: "normal" },
      guestJoinTimeoutMs: 500,
    });

    try {
      await session.snapshotReady;
      expect(session.getConnectionDiagnostics().snapshot).toBe("loaded");

      await vi.advanceTimersByTimeAsync(1_000);
      expect(session.getConnectionDiagnostics().failureReason).toBeNull();
    } finally {
      session.destroy();
    }
  });

  it("records snapshot failed status without crashing", async () => {
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const snapshot: SnapshotClient = {
      fetch: vi.fn(async () => {
        throw new Error("503 Service Unavailable");
      }),
      upload: vi.fn(async () => undefined),
    };

    const session = createLiveSession({
      roomId: "abcdefgh23456789",
      role: "host",
      transport: "broadcast-channel",
      snapshot,
      initialAwareness: { identity: IDENTITY, mode: "normal" },
    });

    try {
      await session.snapshotReady;
      expect(session.getConnectionDiagnostics()).toMatchObject({
        snapshot: "failed",
        lastError: "503 Service Unavailable",
      });
    } finally {
      warnSpy.mockRestore();
      session.destroy();
    }
  });
});

describe("assignCollaboratorSlots", () => {
  it("assigns host slot 0 and cycles distinct colors and glyphs without collisions", () => {
    const slots = assignCollaboratorSlots([30, 10, 20, 40], 20);
    expect(slots.get(20)?.index).toBe(0);
    expect(slots.get(10)?.index).toBe(1);
    expect(slots.get(30)?.index).toBe(2);
    expect(slots.get(40)?.index).toBe(3);

    const colors = new Set(Array.from(slots.values()).map((s) => s.color));
    const glyphs = new Set(Array.from(slots.values()).map((s) => s.glyph));
    expect(colors.size).toBe(4);
    expect(glyphs.size).toBe(4);
  });

  it("identifies default guest names", () => {
    expect(isDefaultGuestName("Guest")).toBe(true);
    expect(isDefaultGuestName("  ")).toBe(true);
    expect(isDefaultGuestName("Alice")).toBe(false);
  });
});
