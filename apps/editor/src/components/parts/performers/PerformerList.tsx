import { useId, type MouseEventHandler, type ReactNode } from "react";
import { ChevronRight, Ellipsis } from "lucide-react";
import { Button, ListRow } from "@viritura/ui";
import { dropIndicatorStyle } from "../styles";
import type { PlayerDragProps } from "../useRosterDrag";
import type { PerformerRow } from "./performerRows";
import styles from "./Performers.module.css";

export interface PerformerListProps {
  rows: readonly PerformerRow[];
  /** The player whose details are expanded below its row. */
  expandedKey?: string;
  onToggle: (row: PerformerRow) => void;
  onOpenMenu: (row: PerformerRow, index: number) => MouseEventHandler<HTMLButtonElement>;
  dragProps: (row: PerformerRow) => PlayerDragProps;
  /** Details of the expanded player, nested below its row. */
  renderDetails: (row: PerformerRow) => ReactNode;
}

/** Players, one line each with their instruments; the open player's details expand below its row. */
export function PerformerList({
  rows,
  expandedKey,
  onToggle,
  onOpenMenu,
  dragProps,
  renderDetails,
}: PerformerListProps) {
  return (
    <div role="list" aria-label="Performers">
      {rows.map((row, index) => (
        <PerformerListRow
          key={row.key}
          row={row}
          expanded={row.key === expandedKey}
          renderDetails={renderDetails}
          onToggle={onToggle}
          onOpenMenu={onOpenMenu(row, index)}
          drag={dragProps(row)}
        />
      ))}
    </div>
  );
}

function PerformerListRow({
  row,
  expanded,
  renderDetails,
  onToggle,
  onOpenMenu,
  drag,
}: {
  row: PerformerRow;
  expanded: boolean;
  renderDetails: PerformerListProps["renderDetails"];
  onToggle: PerformerListProps["onToggle"];
  onOpenMenu: MouseEventHandler<HTMLButtonElement>;
  drag: PlayerDragProps;
}) {
  const { isDragging, dropIndicator, ...dragHandlers } = drag;
  const detailsId = useId();
  return (
    <div
      role="listitem"
      data-testid="performer-row"
      data-expanded={expanded || undefined}
      className={isDragging ? styles.dragging : undefined}
    >
      {dropIndicator === "before" && <div style={dropIndicatorStyle} />}
      {/* Only the row drags, so text in the expanded fields stays selectable. */}
      <div className={styles.row} {...dragHandlers}>
        <ListRow
          className={styles.rowButton}
          onClick={() => onToggle(row)}
          onContextMenu={onOpenMenu}
          aria-expanded={expanded}
          aria-controls={expanded ? detailsId : undefined}
          aria-label={row.namedAfterInstruments ? row.name : `${row.name}: ${row.instruments}`}
          trailing={
            <ChevronRight
              size={12}
              className={expanded ? `${styles.chevron} ${styles.chevronOpen}` : styles.chevron}
              aria-hidden="true"
            />
          }
        >
          <span className={styles.rowText}>
            <span className={`${styles.rowName} ${styles.playerName}`}>{row.name}</span>
            {!row.namedAfterInstruments && <span className={styles.rowDetail}>{row.instruments}</span>}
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
      {expanded && (
        <div id={detailsId} role="region" aria-label={row.name} className={styles.details}>
          {renderDetails(row)}
        </div>
      )}
      {dropIndicator === "after" && <div style={dropIndicatorStyle} />}
    </div>
  );
}
