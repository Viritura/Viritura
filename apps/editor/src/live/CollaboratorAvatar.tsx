/**
 * CollaboratorAvatar — circular profile avatar for live collaboration.
 *
 * Uses a cyclic per-room color paired with a Bravura SMuFL glyph:
 *  - Signed-in user with photo: circular image with a colored ring.
 *  - Named user (signed-in or named guest): colored circle with initial.
 *  - Anonymous guest (no custom name): colored circle with a centered Bravura
 *    glyph so collaborators remain distinguishable without relying on color alone.
 */

import { CenteredGlyph } from "@viritura/ui";
import type { CollaboratorSlot } from "@viritura/crdt";
import styles from "./CollaboratorAvatar.module.css";

export interface CollaboratorAvatarProps {
  readonly displayName: string;
  readonly isAnonymous: boolean;
  readonly avatarUrl?: string | null;
  readonly slot: CollaboratorSlot;
  readonly size?: "sm" | "md";
}

function extractInitial(name: string): string {
  const trimmed = name.trim();
  if (!trimmed) return "?";
  const first = Array.from(trimmed)[0];
  return first ? first.toUpperCase() : "?";
}

export function CollaboratorAvatar({
  displayName,
  isAnonymous,
  avatarUrl,
  slot,
  size = "sm",
}: CollaboratorAvatarProps) {
  const sizeClass = size === "md" ? styles.md : styles.sm;

  if (avatarUrl) {
    const ringStyle = { boxShadow: `0 0 0 2px ${slot.color}` };
    return (
      <span className={`${styles.avatar} ${sizeClass}`} style={ringStyle} aria-hidden="true">
        <img src={avatarUrl} alt="" className={styles.photo} />
      </span>
    );
  }

  const fillStyle = { background: slot.color };
  return (
    <span className={`${styles.avatar} ${sizeClass}`} style={fillStyle} aria-hidden="true">
      {isAnonymous ? (
        <span className={styles.glyph}>
          <CenteredGlyph>{slot.glyph}</CenteredGlyph>
        </span>
      ) : (
        extractInitial(displayName)
      )}
    </span>
  );
}
