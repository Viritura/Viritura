/**
 * CollaboratorCursorBadges — zoom-invariant screen-space badges anchored
 * above each remote collaborator's canvas caret.
 *
 * At rest, each badge shows only a semi-transparent circular icon
 * ({@link CollaboratorAvatar}) so it stays distinguishable without blocking
 * notation. On hover or keyboard focus, it becomes solid and smoothly rolls
 * out the collaborator's full display name.
 */

import type { CSSProperties } from "react";
import type { DisplayList } from "@viritura/renderer";
import type { WriteViewMode } from "@viritura/ui";
import { CollaboratorAvatar } from "../../live";
import { enginePointToVisual, resolveCursorAnchors, type RemoteCollaboratorCursor } from "./collaboratorCursorOverlay";
import styles from "./CollaboratorCursorBadges.module.css";

export interface CollaboratorCursorBadgesProps {
  readonly displayList: DisplayList | null;
  readonly cursors: readonly RemoteCollaboratorCursor[];
  readonly scrollX: number;
  readonly scrollY: number;
  readonly zoom: number;
  readonly viewMode: WriteViewMode;
}

export function CollaboratorCursorBadges({
  displayList,
  cursors,
  scrollX,
  scrollY,
  zoom,
  viewMode,
}: CollaboratorCursorBadgesProps) {
  if (!displayList || cursors.length === 0) return null;

  const anchors = resolveCursorAnchors(displayList, cursors);
  if (anchors.length === 0) return null;

  return (
    <div className={styles.layer} aria-hidden="true">
      {anchors.map(({ cursor, caretX, caretTop, stackIndex }) => {
        const { visualX, visualY } = enginePointToVisual(caretX, caretTop, displayList, viewMode);
        const left = (visualX - scrollX) * zoom;
        const top = (visualY - scrollY) * zoom - 4 - stackIndex * 30;
        const badgeStyle: CSSProperties = {
          background: cursor.slot.color,
          left,
          top,
        };

        return (
          <div key={cursor.clientId} className={styles.badge} style={badgeStyle} tabIndex={0}>
            <CollaboratorAvatar
              displayName={cursor.label}
              isAnonymous={cursor.isAnonymous}
              avatarUrl={cursor.avatarUrl}
              slot={cursor.slot}
              size="md"
            />
            <span className={styles.nameReveal}>{cursor.label}</span>
          </div>
        );
      })}
    </div>
  );
}
