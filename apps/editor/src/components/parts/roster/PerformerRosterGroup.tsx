import { useState, type DragEventHandler, type MouseEventHandler, type ReactNode } from "react";
import { ChevronRight, Ellipsis } from "lucide-react";
import { Button, FormField, FormInput, ListRow } from "@viritura/ui";
import type { Performer } from "@viritura/core";
import { dropIndicatorStyle } from "../styles";
import styles from "./PerformerRosterGroup.module.css";

export interface PerformerRosterGroupProps {
  performer: Performer;
  /** Name shown for the player: its own name or its instruments joined. */
  displayName: string;
  /** Default names shown as placeholders while the player has none of its own. */
  defaultName: string;
  defaultShortName: string;
  instrumentCount: number;
  /** The player's instruments, already rendered as roster rows. */
  children: ReactNode;
  onRename: (updates: Partial<Pick<Performer, "name" | "shortName">>) => void;
  onOpenMenu: MouseEventHandler<HTMLButtonElement>;
  draggable: boolean;
  isDragging: boolean;
  dropIndicator: "before" | "after" | null;
  onDragStart: DragEventHandler<HTMLDivElement>;
  onDragOver?: DragEventHandler<HTMLDivElement>;
  onDrop?: DragEventHandler<HTMLDivElement>;
  onDragEnd: DragEventHandler<HTMLDivElement>;
}

/**
 * A player who plays several instruments (an MNX performer): a header with
 * the player's name, then the player's instruments nested beneath it.
 */
export function PerformerRosterGroup({
  performer,
  displayName,
  defaultName,
  defaultShortName,
  instrumentCount,
  children,
  onRename,
  onOpenMenu,
  draggable,
  isDragging,
  dropIndicator,
  onDragStart,
  onDragOver,
  onDrop,
  onDragEnd,
}: PerformerRosterGroupProps) {
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(performer.name ?? "");
  const [shortName, setShortName] = useState(performer.shortName ?? "");
  const [previous, setPrevious] = useState(performer);
  if (previous !== performer) {
    setPrevious(performer);
    setName(performer.name ?? "");
    setShortName(performer.shortName ?? "");
  }
  const blurOnEnter = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "Enter") event.currentTarget.blur();
  };

  return (
    <div
      className={isDragging ? `${styles.root} ${styles.dragging}` : styles.root}
      draggable={draggable && !editing}
      onDragStart={onDragStart}
      onDragOver={onDragOver}
      onDrop={onDrop}
      onDragEnd={onDragEnd}
      data-testid="performer-roster-group"
    >
      {dropIndicator === "before" && <div style={dropIndicatorStyle} />}
      <div className={styles.header}>
        <ListRow
          className={styles.disclosure}
          onClick={() => setEditing((open) => !open)}
          onContextMenu={onOpenMenu}
          selected={editing}
          aria-expanded={editing}
          tooltip={editing ? "Collapse" : "Edit player name"}
          leading={
            <ChevronRight size={11} className={editing ? `${styles.chevron} ${styles.chevronOpen}` : styles.chevron} />
          }
        >
          <span className={styles.name}>{displayName}</span>
          <span className={styles.detail}>{instrumentCount} instruments</span>
        </ListRow>
        <Button
          size="sm"
          shape="icon"
          variant="ghost"
          className={styles.menu}
          onClick={onOpenMenu}
          ariaLabel={`Player actions for ${displayName}`}
        >
          <Ellipsis size={14} aria-hidden="true" />
        </Button>
      </div>
      {editing && (
        <div className={styles.nameFields}>
          <FormField label="Player name">
            <FormInput
              value={name}
              placeholder={defaultName}
              onChange={(event) => setName(event.target.value)}
              onBlur={() => onRename({ name })}
              onKeyDown={blurOnEnter}
            />
          </FormField>
          <FormField label="Short name">
            <FormInput
              value={shortName}
              placeholder={defaultShortName}
              onChange={(event) => setShortName(event.target.value)}
              onBlur={() => onRename({ shortName })}
              onKeyDown={blurOnEnter}
            />
          </FormField>
        </div>
      )}
      <div className={styles.instruments}>{children}</div>
      {dropIndicator === "after" && <div style={dropIndicatorStyle} />}
    </div>
  );
}
