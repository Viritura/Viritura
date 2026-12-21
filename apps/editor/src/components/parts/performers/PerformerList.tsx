import type { MouseEventHandler } from "react";
import { ChevronRight, Ellipsis } from "lucide-react";
import { Button, ListRow } from "@viritura/ui";
import { dropIndicatorStyle } from "../styles";
import type { PlayerDragProps } from "../useRosterDrag";
import type { PerformerRow } from "./performerRows";
import styles from "./Performers.module.css";

export interface PerformerListProps {
  rows: readonly PerformerRow[];
  activeKey?: string;
  onOpen: (row: PerformerRow, trigger: HTMLButtonElement) => void;
  onOpenMenu: (row: PerformerRow, index: number) => MouseEventHandler<HTMLButtonElement>;
  dragProps: (row: PerformerRow) => PlayerDragProps;
}

/** Flat list of players: one line each, with the instruments they hold as secondary text. */
export function PerformerList({ rows, activeKey, onOpen, onOpenMenu, dragProps }: PerformerListProps) {
  return (
    <div role="list" aria-label="Performers">
      {rows.map((row, index) => (
        <PerformerListRow
          key={row.key}
          row={row}
          active={row.key === activeKey}
          onOpen={onOpen}
          onOpenMenu={onOpenMenu(row, index)}
          drag={dragProps(row)}
        />
      ))}
    </div>
  );
}

function PerformerListRow({
  row,
  active,
  onOpen,
  onOpenMenu,
  drag,
}: {
  row: PerformerRow;
  active: boolean;
  onOpen: PerformerListProps["onOpen"];
  onOpenMenu: MouseEventHandler<HTMLButtonElement>;
  drag: PlayerDragProps;
}) {
  const { isDragging, dropIndicator, ...dragHandlers } = drag;
  return (
    <div
      role="listitem"
      data-testid="performer-row"
      className={isDragging ? styles.dragging : undefined}
      {...dragHandlers}
    >
      {dropIndicator === "before" && <div style={dropIndicatorStyle} />}
      <div className={styles.row}>
        <ListRow
          className={styles.rowButton}
          onClick={(event) => onOpen(row, event.currentTarget)}
          onContextMenu={onOpenMenu}
          selected={active}
          aria-label={`${row.name}: ${row.instruments}`}
          trailing={<ChevronRight size={12} className={styles.chevron} aria-hidden="true" />}
        >
          <span className={styles.rowText}>
            <span className={styles.rowName}>{row.name}</span>
            <span className={styles.rowDetail}>{row.instruments}</span>
          </span>
        </ListRow>
        <Button
          size="sm"
          shape="icon"
          variant="ghost"
          className={styles.rowMenu}
          onClick={onOpenMenu}
          ariaLabel={`Actions for ${row.name}`}
        >
          <Ellipsis size={14} aria-hidden="true" />
        </Button>
      </div>
      {dropIndicator === "after" && <div style={dropIndicatorStyle} />}
    </div>
  );
}
