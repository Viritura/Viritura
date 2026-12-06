import { useState } from "react";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { COLLABORATOR_SLOTS, slotForIndex, type LiveConnectionDiagnostics } from "@viritura/crdt";
import {
  CollaboratorAvatar,
  CollaboratorPresenceList,
  LivePanelView,
  type CollaboratorRowModel,
  type LivePanelViewProps,
} from "../../live";

const noop = () => undefined;

const SAMPLE_URL = "https://app.viritura.com/#live=k9m4p7x2q5r8w3z6";

function InteractiveSampleParticipants({ rows: initialRows }: { rows: CollaboratorRowModel[] }) {
  const [rows, setRows] = useState(initialRows);
  return (
    <CollaboratorPresenceList
      rows={rows}
      onRenameSelf={(nextName) => {
        setRows((prev) =>
          prev.map((row) => (row.isSelf ? { ...row, displayName: nextName, isAnonymous: false } : row)),
        );
      }}
    />
  );
}

const HOST_SOLO_ROWS: CollaboratorRowModel[] = [
  {
    key: "self-1",
    userId: "u-1",
    displayName: "Alice",
    isSelf: true,
    isHost: true,
    isGuest: false,
    isAnonymous: false,
    slot: slotForIndex(0),
  },
];

const MIXED_ROOM_ROWS: CollaboratorRowModel[] = [
  {
    key: "self-1",
    userId: "u-1",
    displayName: "Alice",
    isSelf: true,
    isHost: true,
    isGuest: false,
    isAnonymous: false,
    slot: slotForIndex(0),
  },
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
  },
  {
    key: "peer-3",
    userId: "u-3",
    displayName: "Guest",
    isSelf: false,
    isHost: false,
    isGuest: true,
    isAnonymous: true,
    slot: slotForIndex(2),
    locationLabel: "Viewing m24",
    focusMeasureIndex: 23,
  },
  {
    key: "peer-4",
    userId: "u-4",
    displayName: "Guest",
    isSelf: false,
    isHost: false,
    isGuest: true,
    isAnonymous: true,
    slot: slotForIndex(3),
  },
];

const ANON_SELF_ROWS: CollaboratorRowModel[] = [
  {
    key: "self-anon",
    userId: "u-anon",
    displayName: "Guest",
    isSelf: true,
    isHost: false,
    isGuest: true,
    isAnonymous: true,
    slot: slotForIndex(2),
  },
  {
    key: "host-1",
    userId: "u-1",
    displayName: "Alice",
    isSelf: false,
    isHost: true,
    isGuest: false,
    isAnonymous: false,
    slot: slotForIndex(0),
    locationLabel: "m4·b3",
  },
];

function CardFrame({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div
      style={{
        background: "var(--surface-raised)",
        border: "1px solid var(--border)",
        borderRadius: 10,
        boxShadow: "0 8px 24px rgb(0 0 0 / 24%)",
        display: "flex",
        flexDirection: "column",
        padding: "var(--space-3)",
        width: 312,
      }}
    >
      <div
        style={{
          color: "var(--text-muted)",
          fontSize: 11,
          fontWeight: 600,
          letterSpacing: "0.06em",
          marginBottom: 10,
          textTransform: "uppercase",
        }}
      >
        {title}
      </div>
      {children}
    </div>
  );
}

const BASE_ARGS: LivePanelViewProps = {
  active: true,
  roomId: "k9m4p7x2q5r8w3z6",
  role: "host",
  connection: {
    phase: "connected",
    transport: "webrtc",
    signaling: "connected",
    snapshot: "loaded",
    remotePeerCount: 2,
    reconnectAttempts: 0,
    failureReason: null,
    lastError: null,
  },
  readOnlyReason: null,
  shareUrl: SAMPLE_URL,
  participantsSlot: <InteractiveSampleParticipants rows={MIXED_ROOM_ROWS} />,
  onStart: noop,
  onCopy: noop,
  onRetry: noop,
  onLeave: noop,
  diagnosticsDefaultOpen: true,
};

const meta: Meta<typeof LivePanelView> = {
  title: "App/Live Collaboration Panel",
  component: LivePanelView,
  args: BASE_ARGS,
  decorators: [
    (Story) => (
      <div style={{ padding: 20 }}>
        <Story />
      </div>
    ),
  ],
};

export default meta;

export const AllConnectionStates: StoryObj<typeof LivePanelView> = {
  render: () => {
    const states: Array<{
      title: string;
      role: "host" | "guest";
      conn: LiveConnectionDiagnostics;
      rows?: CollaboratorRowModel[];
    }> = [
      {
        title: "1. Connecting (guest)",
        role: "guest",
        conn: {
          phase: "connecting",
          transport: "webrtc",
          signaling: "connecting",
          snapshot: "loading",
          remotePeerCount: 0,
          reconnectAttempts: 0,
          failureReason: null,
          lastError: null,
        },
      },
      {
        title: "2. Waiting for collaborators (host)",
        role: "host",
        conn: {
          phase: "waiting",
          transport: "webrtc",
          signaling: "connected",
          snapshot: "empty",
          remotePeerCount: 0,
          reconnectAttempts: 0,
          failureReason: null,
          lastError: null,
        },
        rows: HOST_SOLO_ROWS,
      },
      {
        title: "3. Connected (named + Bravura anonymous guests)",
        role: "host",
        conn: {
          phase: "connected",
          transport: "webrtc",
          signaling: "connected",
          snapshot: "loaded",
          remotePeerCount: 3,
          reconnectAttempts: 0,
          failureReason: null,
          lastError: null,
        },
        rows: MIXED_ROOM_ROWS,
      },
      {
        title: "4. Connected (anonymous guest self, inline rename)",
        role: "guest",
        conn: {
          phase: "connected",
          transport: "webrtc",
          signaling: "connected",
          snapshot: "loaded",
          remotePeerCount: 1,
          reconnectAttempts: 0,
          failureReason: null,
          lastError: null,
        },
        rows: ANON_SELF_ROWS,
      },
      {
        title: "5. Reconnecting",
        role: "host",
        conn: {
          phase: "reconnecting",
          transport: "webrtc",
          signaling: "disconnected",
          snapshot: "loaded",
          remotePeerCount: 0,
          reconnectAttempts: 2,
          failureReason: null,
          lastError: null,
        },
        rows: HOST_SOLO_ROWS,
      },
      {
        title: "6. Failed: signaling unreachable",
        role: "host",
        conn: {
          phase: "failed",
          transport: "webrtc",
          signaling: "disconnected",
          snapshot: "failed",
          remotePeerCount: 0,
          reconnectAttempts: 4,
          failureReason: "signaling-unreachable",
          lastError: "Unable to reach the live-collaboration signaling server.",
        },
      },
    ];

    return (
      <div
        style={{
          display: "grid",
          gap: 16,
          gridTemplateColumns: "repeat(auto-fill, minmax(320px, 1fr))",
          maxWidth: 1040,
        }}
      >
        {states.map((s) => (
          <CardFrame key={s.title} title={s.title}>
            <LivePanelView
              {...BASE_ARGS}
              role={s.role}
              connection={s.conn}
              participantsSlot={s.rows ? <InteractiveSampleParticipants rows={s.rows} /> : null}
              diagnosticsDefaultOpen={s.conn.phase === "failed"}
            />
          </CardFrame>
        ))}
        <CardFrame title="Bravura anonymous glyph palette (all 10 slots)">
          <div style={{ display: "flex", flexWrap: "wrap", gap: 10 }}>
            {COLLABORATOR_SLOTS.map((slot) => (
              <div
                key={slot.index}
                style={{ alignItems: "center", display: "flex", flexDirection: "column", gap: 4, width: 50 }}
              >
                <CollaboratorAvatar displayName={slot.glyphName} isAnonymous slot={slot} size="md" />
                <span style={{ color: "var(--text-muted)", fontSize: 10 }}>{slot.glyphName}</span>
              </div>
            ))}
          </div>
        </CardFrame>
      </div>
    );
  },
};

export const BravuraAvatarPalette: StoryObj<typeof LivePanelView> = {
  render: () => (
    <div style={{ display: "flex", flexWrap: "wrap", gap: 16 }}>
      {COLLABORATOR_SLOTS.map((slot) => (
        <div
          key={slot.index}
          style={{ alignItems: "center", display: "flex", flexDirection: "column", gap: 6, width: 72 }}
        >
          <CollaboratorAvatar displayName={slot.glyphName} isAnonymous slot={slot} size="md" />
          <span style={{ color: "var(--text-muted)", fontSize: 11 }}>{slot.glyphName}</span>
        </div>
      ))}
    </div>
  ),
};

export const Connected: StoryObj<typeof LivePanelView> = {};

export const FailedSignaling: StoryObj<typeof LivePanelView> = {
  args: {
    connection: {
      phase: "failed",
      transport: "webrtc",
      signaling: "disconnected",
      snapshot: "failed",
      remotePeerCount: 0,
      reconnectAttempts: 4,
      failureReason: "signaling-unreachable",
      lastError: "Unable to reach the live-collaboration signaling server.",
    },
    participantsSlot: null,
  },
};
