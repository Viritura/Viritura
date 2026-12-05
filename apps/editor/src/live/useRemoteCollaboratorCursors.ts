/**
 * useRemoteCollaboratorCursors — derives render-ready remote collaborator
 * cursors (with cyclic per-room color and Bravura glyph) from the active
 * live session's awareness state. Returns a stable empty array when no
 * live session is active so solo editing pays zero overhead.
 */

import { useMemo } from "react";
import { isDefaultGuestName, slotForIndex } from "@viritura/crdt";
import type { RemoteCollaboratorCursor } from "../components/ScoreCanvas/collaboratorCursorOverlay";
import { useRoomCollaboratorSlots } from "./useRoomCollaboratorSlots";

const EMPTY_CURSORS: readonly RemoteCollaboratorCursor[] = [];

export function useRemoteCollaboratorCursors(): readonly RemoteCollaboratorCursor[] {
  const { session, remotePeers, slots } = useRoomCollaboratorSlots();

  return useMemo(() => {
    if (!session || remotePeers.length === 0) return EMPTY_CURSORS;

    const out: RemoteCollaboratorCursor[] = [];
    for (const peer of remotePeers) {
      const cursor = peer.state.cursor;
      if (!cursor) continue;
      const slot = slots.get(peer.clientId) ?? slotForIndex(out.length);
      const { identity } = peer.state;
      const isAnon = identity.isGuest && isDefaultGuestName(identity.displayName);
      out.push({
        clientId: peer.clientId,
        slot,
        label: isAnon ? slot.glyphName : identity.displayName,
        isAnonymous: isAnon,
        avatarUrl: identity.avatarUrl,
        measureIndex: cursor.measureIndex,
        partIndex: cursor.partIndex,
        staffIndex: cursor.staffIndex,
      });
    }
    return out.length > 0 ? out : EMPTY_CURSORS;
  }, [session, remotePeers, slots]);
}
