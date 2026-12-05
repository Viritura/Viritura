/**
 * useRemoteCollaboratorCursors — derives render-ready remote collaborator
 * cursors (with cyclic per-room color and Bravura glyph) from the active
 * live session's awareness state. Returns a stable empty array when no
 * live session is active so solo editing pays zero overhead.
 */

import { useCallback, useMemo, useSyncExternalStore } from "react";
import { assignCollaboratorSlots, isDefaultGuestName, slotForIndex } from "@viritura/crdt";
import type { RemoteCollaboratorCursor } from "../components/ScoreCanvas/collaboratorCursorOverlay";
import { useLiveSessionStore } from "./liveSessionStore";
import { useRemotePeers } from "./useRemotePeers";

const EMPTY_CURSORS: readonly RemoteCollaboratorCursor[] = [];

export function useRemoteCollaboratorCursors(): readonly RemoteCollaboratorCursor[] {
  const session = useLiveSessionStore((s) => s.session);
  const role = useLiveSessionStore((s) => s.role);
  const remotePeers = useRemotePeers();

  const subscribeHost = useCallback(
    (onChange: () => void) => (session ? session.bridge.onHostClaimChange(onChange) : () => undefined),
    [session],
  );
  const getHostSnapshot = useCallback(() => (session ? session.bridge.getHostClientId() : null), [session]);
  const hostClientId = useSyncExternalStore(subscribeHost, getHostSnapshot, () => null);

  return useMemo(() => {
    if (!session || remotePeers.length === 0) return EMPTY_CURSORS;
    const localClientId = session.doc.clientID;
    const effectiveHostId = hostClientId ?? (role === "host" ? localClientId : null);
    const allClientIds = [localClientId, ...remotePeers.map((p) => p.clientId)];
    const slots = assignCollaboratorSlots(allClientIds, effectiveHostId);

    const out: RemoteCollaboratorCursor[] = [];
    for (const peer of remotePeers) {
      const cursor = peer.state.cursor;
      if (!cursor) continue;
      const slot = slots.get(peer.clientId) ?? slotForIndex(out.length);
      const { identity } = peer.state;
      const isAnon = identity.isGuest && isDefaultGuestName(identity.displayName);
      out.push({
        clientId: peer.clientId,
        color: slot.color,
        glyph: slot.glyph,
        label: isAnon ? slot.glyphName : identity.displayName,
        measureIndex: cursor.measureIndex,
        partIndex: cursor.partIndex,
        staffIndex: cursor.staffIndex,
      });
    }
    return out.length > 0 ? out : EMPTY_CURSORS;
  }, [session, role, hostClientId, remotePeers]);
}
