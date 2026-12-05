/**
 * CollaboratorPresence — list of peers currently in the active live
 * session, including the local user. Each row renders a circular
 * {@link CollaboratorAvatar} with a collision-free cyclic color and
 * Bravura glyph (for anonymous guests), Host/Guest badges, optional
 * cursor location ("m12·b2"), and inline rename for guest users.
 *
 * Rendered as a proper `<ul role="list">` so it's queryable by
 * accessible role/name from Playwright (E2E asserts on
 * `getByRole("listitem", { name: /…/ })`) — no `data-testid` needed.
 */

import { useCallback, useMemo, useSyncExternalStore } from "react";
import {
  assignCollaboratorSlots,
  isDefaultGuestName,
  slotForIndex,
  type CollaboratorIdentity,
  type VirituraAwarenessState,
} from "@viritura/crdt";
import { CollaboratorPresenceList, type CollaboratorRowModel } from "./CollaboratorPresenceList";
import { setStoredGuestName } from "./identity";
import { jumpToMeasure, useLiveSessionStore } from "./liveSessionStore";
import { useRemotePeers } from "./useRemotePeers";

interface CollaboratorPresenceProps {
  /** The local user's identity (rendered first when present). */
  readonly localIdentity?: CollaboratorIdentity | null;
}

export function CollaboratorPresence({ localIdentity }: CollaboratorPresenceProps) {
  const session = useLiveSessionStore((s) => s.session);
  const role = useLiveSessionStore((s) => s.role);
  const remotePeers = useRemotePeers();

  const subscribeHost = useCallback(
    (onChange: () => void) => (session ? session.bridge.onHostClaimChange(onChange) : () => undefined),
    [session],
  );
  const getHostSnapshot = useCallback(() => (session ? session.bridge.getHostClientId() : null), [session]);
  const hostClientId = useSyncExternalStore(subscribeHost, getHostSnapshot, () => null);

  const rows = useMemo<readonly CollaboratorRowModel[]>(() => {
    if (!session) return [];
    const localClientId = session.doc.clientID;
    const effectiveHostId = hostClientId ?? (role === "host" ? localClientId : null);
    const allClientIds = [localClientId, ...remotePeers.map((p) => p.clientId)];
    const slots = assignCollaboratorSlots(allClientIds, effectiveHostId);

    const out: CollaboratorRowModel[] = [];
    if (localIdentity) {
      const slot = slots.get(localClientId) ?? slotForIndex(0);
      out.push({
        key: `self-${localClientId}`,
        userId: localIdentity.userId,
        displayName: localIdentity.displayName,
        isSelf: true,
        isHost: effectiveHostId === localClientId,
        isGuest: localIdentity.isGuest,
        isAnonymous: localIdentity.isGuest && isDefaultGuestName(localIdentity.displayName),
        avatarUrl: localIdentity.avatarUrl,
        slot,
      });
    }

    for (const peer of remotePeers) {
      const { identity } = peer.state;
      const slot = slots.get(peer.clientId) ?? slotForIndex(out.length);
      out.push({
        key: String(peer.clientId),
        userId: identity.userId,
        displayName: identity.displayName,
        isSelf: false,
        isHost: effectiveHostId === peer.clientId,
        isGuest: identity.isGuest,
        isAnonymous: identity.isGuest && isDefaultGuestName(identity.displayName),
        avatarUrl: identity.avatarUrl,
        slot,
        mode: peer.state.mode,
        locationLabel: formatLocation(peer.state),
        cursorMeasureIndex: peer.state.cursor?.measureIndex,
      });
    }
    return out;
  }, [session, role, hostClientId, localIdentity, remotePeers]);

  if (!session) return null;

  return (
    <CollaboratorPresenceList
      rows={rows}
      onRenameSelf={(nextName) => {
        setStoredGuestName(nextName);
      }}
      onJumpToMeasure={jumpToMeasure}
    />
  );
}

function formatLocation(state: VirituraAwarenessState): string | undefined {
  const c = state.cursor;
  if (!c) return undefined;
  return `m${c.measureIndex + 1}·b${(c.beatPosition + 1).toFixed(0)}`;
}
