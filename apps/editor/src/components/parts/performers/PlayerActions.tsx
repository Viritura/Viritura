import { useId } from "react";
import { Button } from "@viritura/ui";
import type { PerformerRow } from "./performerRows";
import styles from "./Performers.module.css";

export interface PlayerActionsProps {
  row: PerformerRow;
  rows: readonly PerformerRow[];
  onRemove: (row: PerformerRow, index: number) => void;
}

export function PlayerActions({ row, rows, onRemove }: PlayerActionsProps) {
  const reasonId = useId();
  const index = rows.indexOf(row);
  const removable = rows.length > 1 && row.partIds.length > 0;
  return (
    <div className={styles.section}>
      <div role="group" aria-label={`Actions for ${row.name}`} className={styles.editorActions}>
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
