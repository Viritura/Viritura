import { useId, useLayoutEffect, useRef } from "react";
import { Button } from "@viritura/ui";
import { moveMenuItems } from "./performerMenus";
import type { PerformerRow } from "./performerRows";
import styles from "./Performers.module.css";

export interface PlayerActionsProps {
  row: PerformerRow;
  rows: readonly PerformerRow[];
  /** Moves a player before or after another; omit when the roster cannot be reordered. */
  onReorder?: (from: string, to: string, after: boolean) => void;
  onRemove: (row: PerformerRow, index: number) => void;
}

/** Reorder and remove the expanded player: the keyboard and single-pointer alternative to dragging. */
export function PlayerActions({ row, rows, onReorder, onRemove }: PlayerActionsProps) {
  const reasonId = useId();
  const upRef = useRef<HTMLButtonElement>(null);
  const downRef = useRef<HTMLButtonElement>(null);
  const pressed = useRef<"up" | "down" | null>(null);
  const index = rows.indexOf(row);
  const [up, down] = moveMenuItems(
    rows.map((candidate) => candidate.partIds[0]),
    index,
    onReorder,
  );
  const canMoveUp = !!up?.action;
  const canMoveDown = !!down?.action;
  const removable = rows.length > 1 && row.partIds.length > 0;
  // A move that reaches the end of the list disables the pressed button; keep focus on the other one.
  useLayoutEffect(() => {
    const last = pressed.current;
    pressed.current = null;
    if (last === "up" && !canMoveUp) downRef.current?.focus();
    if (last === "down" && !canMoveDown) upRef.current?.focus();
  }, [canMoveUp, canMoveDown]);
  return (
    <div className={styles.section}>
      <div role="group" aria-label={`Actions for ${row.name}`} className={styles.editorActions}>
        {up && (
          <Button
            ref={upRef}
            size="sm"
            disabled={!canMoveUp}
            onClick={() => {
              pressed.current = "up";
              up.action?.();
            }}
          >
            Move up
          </Button>
        )}
        {down && (
          <Button
            ref={downRef}
            size="sm"
            disabled={!canMoveDown}
            onClick={() => {
              pressed.current = "down";
              down.action?.();
            }}
          >
            Move down
          </Button>
        )}
        <Button
          size="sm"
          variant="danger"
          disabled={!removable}
          aria-describedby={removable ? undefined : reasonId}
          onClick={() => onRemove(row, index)}
        >
          Remove player
        </Button>
      </div>
      {!removable && (
        <p id={reasonId} className={styles.helper}>
          A score needs at least one player.
        </p>
      )}
    </div>
  );
}
