/**
 * CollaboratorPresenceList — compact horizontal stack of circular
 * {@link CollaboratorAvatar} badges. Names, roles, and cursor locations
 * appear in a tooltip on hover so the popover stays compact; clicking an
 * anonymous guest's own avatar opens an inline rename field below the stack.
 */

import { useState, type FormEvent } from "react";
import { Check, X } from "lucide-react";
import { Button, FormInput, Tooltip } from "@viritura/ui";
import type { CollaboratorSlot } from "@viritura/crdt";
import { CollaboratorAvatar } from "./CollaboratorAvatar";
import styles from "./CollaboratorPresence.module.css";

export interface CollaboratorRowModel {
  readonly key: string;
  readonly userId: string;
  readonly displayName: string;
  readonly isSelf: boolean;
  readonly isHost: boolean;
  readonly isGuest: boolean;
  readonly isAnonymous: boolean;
  readonly avatarUrl?: string | null;
  readonly slot: CollaboratorSlot;
  readonly mode?: string;
  readonly locationLabel?: string;
  readonly cursorMeasureIndex?: number;
}

export interface CollaboratorPresenceListProps {
  readonly rows: readonly CollaboratorRowModel[];
  readonly onRenameSelf?: (nextName: string) => void;
  readonly onJumpToMeasure?: (measureIndex: number) => void;
}

function buildTooltip(row: CollaboratorRowModel, fullLabel: string, canRename: boolean, canJump: boolean): string {
  const parts = [fullLabel];
  if (row.isHost) parts.push("Host");
  else if (row.isGuest) parts.push("Guest");
  if (row.locationLabel) parts.push(row.locationLabel);
  if (canRename) parts.push("Click to rename");
  else if (canJump) parts.push("Click to jump");
  return parts.join(" · ");
}

export function CollaboratorPresenceList({ rows, onRenameSelf, onJumpToMeasure }: CollaboratorPresenceListProps) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState("");

  if (rows.length === 0) return null;

  const selfRow = rows.find((r) => r.isSelf);
  const canRenameSelf = Boolean(selfRow && selfRow.isGuest && onRenameSelf);

  function beginEdit(currentName: string, isAnonymous: boolean): void {
    setDraft(isAnonymous ? "" : currentName);
    setEditing(true);
  }

  function commitEdit(e: FormEvent): void {
    e.preventDefault();
    const trimmed = draft.trim();
    if (trimmed.length > 0) {
      onRenameSelf?.(trimmed);
    }
    setEditing(false);
  }

  return (
    <div className={styles.wrap}>
      <ul className={styles.list} role="list" aria-label="Live session participants">
        {rows.map((row) => {
          const label = row.isAnonymous ? row.slot.glyphName : row.displayName;
          const fullLabel = row.isSelf ? `${label} (you)` : label;
          const canRename = row.isSelf && canRenameSelf;
          const jumpMeasure = !row.isSelf && onJumpToMeasure ? row.cursorMeasureIndex : undefined;
          const canJump = jumpMeasure !== undefined;
          const tooltipText = buildTooltip(row, fullLabel, canRename, canJump);

          const avatarNode = (
            <span className={styles.avatarRing}>
              <CollaboratorAvatar
                displayName={label}
                isAnonymous={row.isAnonymous}
                avatarUrl={row.avatarUrl}
                slot={row.slot}
                size="md"
              />
            </span>
          );

          const itemStyle = { color: row.slot.color };

          return (
            <li
              key={row.key}
              className={styles.item}
              style={itemStyle}
              data-user-id={row.userId}
              data-self={row.isSelf ? "true" : undefined}
              data-mode={row.mode}
            >
              <span className={styles.srOnly}>{fullLabel}</span>
              <Tooltip content={tooltipText}>
                {canRename ? (
                  // eslint-disable-next-line no-restricted-syntax -- bespoke circular avatar trigger inside Tooltip
                  <button
                    type="button"
                    className={styles.avatarTrigger}
                    aria-label={`Edit display name (${fullLabel})`}
                    onClick={() => beginEdit(row.displayName, row.isAnonymous)}
                  >
                    {avatarNode}
                  </button>
                ) : canJump ? (
                  // eslint-disable-next-line no-restricted-syntax -- bespoke circular avatar jump trigger inside Tooltip
                  <button
                    type="button"
                    className={styles.avatarTrigger}
                    aria-label={`Jump to ${label}`}
                    onClick={() => onJumpToMeasure?.(jumpMeasure)}
                  >
                    {avatarNode}
                  </button>
                ) : (
                  <span tabIndex={0} className={styles.avatarTrigger}>
                    {avatarNode}
                  </span>
                )}
              </Tooltip>
            </li>
          );
        })}
      </ul>

      {canRenameSelf && editing ? (
        <form className={styles.renameForm} onSubmit={commitEdit}>
          <FormInput
            type="text"
            className={styles.renameInput}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Escape") setEditing(false);
            }}
            placeholder="Display name"
            aria-label="Edit display name"
            autoFocus
            maxLength={40}
          />
          <Button type="submit" variant="ghost" shape="icon" size="xs" ariaLabel="Save name">
            <Check size={12} aria-hidden="true" />
          </Button>
          <Button
            type="button"
            variant="ghost"
            shape="icon"
            size="xs"
            ariaLabel="Cancel rename"
            onClick={() => setEditing(false)}
          >
            <X size={12} aria-hidden="true" />
          </Button>
        </form>
      ) : null}
    </div>
  );
}
