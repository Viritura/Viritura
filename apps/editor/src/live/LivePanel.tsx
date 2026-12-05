/**
 * LivePanel — body content for the activity-bar Live popover.
 *
 * Mirrors the VS Code Live Share side panel: a single surface that holds
 * every live-collaboration affordance — connection status, failure/retry
 * feedback, start/copy/leave controls, participant roster, and collapsible
 * connection diagnostics.
 *
 * Intentionally has no chrome of its own (no header bar, no card frame);
 * it's mounted inside {@link LiveActivityButton}'s Radix Popover which
 * supplies the surface treatment.
 */

import { useCallback } from "react";
import { toast } from "sonner";
import type { CollaboratorIdentity } from "@viritura/crdt";
import { CollaboratorPresence } from "./CollaboratorPresence";
import { LivePanelView } from "./LivePanelView";
import { useLiveSessionStore } from "./liveSessionStore";
import { useDocumentStore } from "../store/DocumentContext";
import { buildShareUrl, clearLiveRoomIdFromUrl, setLiveRoomIdInUrl } from "./liveUrl";

export interface LivePanelProps {
  readonly identity: CollaboratorIdentity | null;
  readonly scoreId?: string;
}

export function LivePanel({ identity, scoreId }: LivePanelProps) {
  const session = useLiveSessionStore((s) => s.session);
  const roomId = useLiveSessionStore((s) => s.roomId);
  const role = useLiveSessionStore((s) => s.role);
  const connection = useLiveSessionStore((s) => s.connection);
  const hostEndedSession = useLiveSessionStore((s) => s.hostEndedSession);
  const startLive = useLiveSessionStore((s) => s.startLive);
  const retryLive = useLiveSessionStore((s) => s.retryLive);
  const stopLive = useLiveSessionStore((s) => s.stopLive);
  const dismissHostEndedNotice = useLiveSessionStore((s) => s.dismissHostEndedNotice);
  const readOnlyReason = useDocumentStore((s) => s.readOnlyReason);

  const handleStart = useCallback(() => {
    if (readOnlyReason !== null) {
      toast.info(readOnlyReason);
      return;
    }
    if (!identity) {
      toast.error("Pick a display name before going live.");
      return;
    }
    const id = startLive({ identity, scoreId, role: "host" });
    setLiveRoomIdInUrl(id);
    const shareUrl = buildShareUrl(id);
    void copyToClipboard(shareUrl).then((ok) => {
      if (ok) toast.success("Live session started — link copied.");
      else toast.message("Live session started", { description: shareUrl });
    });
  }, [identity, readOnlyReason, scoreId, startLive]);

  const handleCopy = useCallback(() => {
    if (!roomId) return;
    const shareUrl = buildShareUrl(roomId);
    void copyToClipboard(shareUrl).then((ok) => {
      if (ok) toast.success("Live link copied.");
      else toast.message("Live link", { description: shareUrl });
    });
  }, [roomId]);

  const handleRetry = useCallback(() => {
    try {
      const id = retryLive();
      if (id) toast.message("Retrying live connection");
    } catch {
      toast.error("Could not reconnect to the live session.");
    }
  }, [retryLive]);

  const handleLeave = useCallback(() => {
    stopLive();
    clearLiveRoomIdFromUrl();
    toast.message("Left live session");
  }, [stopLive]);

  const active = Boolean(session || connection?.phase === "failed");
  const shareUrl = roomId ? buildShareUrl(roomId) : null;

  return (
    <LivePanelView
      active={active}
      roomId={roomId}
      role={role ?? "host"}
      connection={connection}
      hostEndedSession={hostEndedSession}
      readOnlyReason={readOnlyReason}
      shareUrl={shareUrl}
      participantsSlot={session ? <CollaboratorPresence localIdentity={identity} /> : null}
      onStart={handleStart}
      onCopy={handleCopy}
      onRetry={handleRetry}
      onLeave={handleLeave}
      onDismissHostEnded={dismissHostEndedNotice}
    />
  );
}

async function copyToClipboard(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    /* fall through */
  }
  return false;
}
