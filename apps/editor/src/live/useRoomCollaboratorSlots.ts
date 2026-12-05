/**
 * useRoomCollaboratorSlots — resolves the active live session's effective
 * host clientID and collision-free cyclic collaborator slots for every peer
 * currently in the room. Shared by the participant avatar stack and the
 * canvas remote-cursor overlay so both surfaces always agree on colors and
 * Bravura glyphs.
 */

import { useCallback, useMemo, useSyncExternalStore } from "react";
import { assignCollaboratorSlots, type CollaboratorSlot, type LiveSession } from "@viritura/crdt";
import { useLiveSessionStore } from "./liveSessionStore";
import { useRemotePeers, type RemotePeer } from "./useRemotePeers";

export interface RoomCollaboratorSlots {
  readonly session: LiveSession | null;
  readonly remotePeers: readonly RemotePeer[];
  readonly effectiveHostId: number | null;
  readonly slots: ReadonlyMap<number, CollaboratorSlot>;
}

const EMPTY_SLOTS: ReadonlyMap<number, CollaboratorSlot> = new Map();

export function useRoomCollaboratorSlots(): RoomCollaboratorSlots {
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
    if (!session) {
      return { session: null, remotePeers, effectiveHostId: null, slots: EMPTY_SLOTS };
    }
    const localClientId = session.doc.clientID;
    const effectiveHostId = hostClientId ?? (role === "host" ? localClientId : null);
    const allClientIds = [localClientId, ...remotePeers.map((p) => p.clientId)];
    const slots = assignCollaboratorSlots(allClientIds, effectiveHostId);
    return { session, remotePeers, effectiveHostId, slots };
  }, [session, role, hostClientId, remotePeers]);
}
