import { useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState, type Ref } from "react";
import { ContextMenu, PanelScrollArea, type ContextMenuState } from "@viritura/ui";
import type { Part, Score } from "@viritura/core";
import { useDocumentStore } from "../../../store/DocumentContext";
import { isPercussionPart } from "../../../score/kitInput";
import { resolveDrumKitTarget } from "../../../commands/drumKitCommands";
import type { PartListPanelProps } from "../../PartListPanel";
import { InstrumentsEmptyState } from "../InstrumentsEmptyState";
import { InstrumentPickerDialog } from "../InstrumentPickerDialog";
import { buildPartDisplayMap } from "../partDisplayMap";
import { useChangeInstrument } from "../useChangeInstrument";
import { usePartListDrumKit } from "../usePartListDrumKit";
import { usePartListStringTuning } from "../usePartListStringTuning";
import { usePerformerRosterActions } from "../usePerformerRosterActions";
import { useRosterDrag } from "../useRosterDrag";
import { useDragAutoscroll } from "../../../hooks/useDragAutoscroll";
import { buildPerformerRows, findPerformerRow, performerForStaff, type PerformerRow } from "./performerRows";
import { instrumentMenuFor, moveMenuItems, playerMenuFor, type PerformerMenuArgs } from "./performerMenus";
import { useInstrumentViewOrder } from "./instrumentViewOrder";
import { useAddPlayerWorkflow } from "./useAddPlayerWorkflow";
import { PerformerList } from "./PerformerList";
import { PerformerDetails } from "./PerformerDetails";
import { PlayerActions } from "./PlayerActions";
import { InstrumentDetails } from "./InstrumentDetails";
import { AddPlayerWorkflow, ChangeInstrumentWorkflow } from "./PerformerDialogs";
import styles from "./Performers.module.css";

const EMPTY_PARTS: readonly Part[] = [];

export interface PerformersModeProps extends PartListPanelProps {
  /** Add every instrument of an ensemble template in one edit. */
  readonly onAddEnsemble?: (templateId: string) => void;
  /** Show a bar in the score beside the panel. */
  readonly onGoToMeasure?: (measureIndex: number) => void;
  readonly staffNavigationRef?: Ref<(partIds: readonly string[]) => void>;
}

export function PerformersMode({
  onAddInstrument,
  onAddEnsemble,
  onRemoveInstrument,
  onReorderInstrument,
  onPartUpdate,
  onSelectedPartsChange,
  onGoToMeasure,
  staffNavigationRef,
}: PerformersModeProps) {
  const score = useDocumentStore((s) => s.score);
  const updateScore = useDocumentStore((s) => s.updateScore);
  const [openedPlayer, setOpenedPlayer] = useState<{ key: string; fromStaff: boolean } | null>(null);
  const rosterRef = useRef<HTMLDivElement>(null);
  const removedIndex = useRef<number | null>(null);
  const [contextMenu, setContextMenu] = useState<ContextMenuState | null>(null);
  /** The part whose player is getting another instrument, while the picker is open. */
  const [doublingHostId, setDoublingHostId] = useState<string | null>(null);
  const { onEditDrumKit } = usePartListDrumKit(score);
  const { onEditStringTuning, onRemoveStringTuning } = usePartListStringTuning(score);
  const changeInstrument = useChangeInstrument({ score, updateScore, onAddInstrument });
  const performerActions = usePerformerRosterActions(score, updateScore);
  const addPlayer = useAddPlayerWorkflow(score, onAddInstrument);
  const { ref: listRef } = useDragAutoscroll<HTMLDivElement>();
  const rows = useMemo(() => (score ? buildPerformerRows(score) : []), [score]);
  const instrumentOrder = useInstrumentViewOrder();
  const displayMap = useMemo(() => buildPartDisplayMap(score?.parts ?? []), [score]);
  const parts = score?.parts ?? EMPTY_PARTS;
  const { playerDragProps } = useRosterDrag(parts, !!onReorderInstrument && parts.length > 1, onReorderInstrument);
  const expandedRow = rows.find((row) => row.key === openedPlayer?.key);
  useImperativeHandle(
    staffNavigationRef,
    () => (partIds) => {
      const row = performerForStaff(rows, partIds);
      if (row) setOpenedPlayer({ key: row.key, fromStaff: true });
    },
    [rows],
  );
  useLayoutEffect(() => {
    if (removedIndex.current !== null) {
      const toggles = rosterRef.current?.querySelectorAll<HTMLElement>("[aria-expanded]") ?? [];
      toggles[Math.min(removedIndex.current, toggles.length - 1)]?.focus();
      removedIndex.current = null;
    }
    // Following a staff click keeps focus in the score; just bring the player into view.
    if (openedPlayer?.fromStaff) {
      rosterRef.current?.querySelector<HTMLElement>('[data-expanded="true"]')?.scrollIntoView?.({ block: "nearest" });
    }
  }, [openedPlayer]);
  // Keep the full score available when following a staff click, so another staff can be selected.
  const highlighted = openedPlayer?.fromStaff ? "" : (expandedRow?.partIds.join("\n") ?? "");
  useEffect(() => {
    if (!onSelectedPartsChange) return;
    onSelectedPartsChange(highlighted ? highlighted.split("\n") : []);
    return () => onSelectedPartsChange([]);
  }, [highlighted, onSelectedPartsChange]);

  if (!score) return <div className={styles.empty}>No score loaded.</div>;

  const menuArgs: PerformerMenuArgs = {
    score,
    playerCount: rows.length,
    setContextMenu,
    onAddInstrumentToPlayer: setDoublingHostId,
    onRemovePlayer: performerActions.removePlayer,
    onChangeInstrument: changeInstrument.setPartId,
    onEditDrumKit,
    onEditStringTuning,
    onRemoveStringTuning,
    onRemoveInstrument,
  };
  const instrumentName = (part: Part) => (part.id ? displayMap.get(part.id)?.displayName : undefined) ?? part.name;
  const playerIds = rows.map((row) => row.partIds[0]);
  const removePlayer = (row: PerformerRow, index: number) => {
    removedIndex.current = index;
    setOpenedPlayer(null);
    performerActions.removePlayer(row.partIds);
  };
  const renderPlayerDetails = (row: PerformerRow) => {
    const instruments = instrumentOrder.orderedParts(row.parts);
    const instrumentIds = instruments.map((part) => part.id);
    return (
      <PerformerDetails
        key={row.key}
        row={row}
        score={score}
        houseStyle={score.instrumentChangeStyle}
        instrumentName={instrumentName}
        instruments={instruments}
        onRename={(updates) => performerActions.renamePlayer(row.performerIndex ?? -1, updates)}
        onSetChangeLabels={(updates) => performerActions.setChangeLabels(row.performerIndex ?? -1, updates)}
        renderInstrumentDetails={(part) => (
          <InstrumentDetails
            part={part}
            switches={row.switches}
            kitRows={kitRowsFor(score, part)}
            onUpdate={onPartUpdate}
            onChangeInstrument={changeInstrument.setPartId}
            onEditDrumKit={onEditDrumKit}
            onEditStringTuning={onEditStringTuning}
            onRemoveStringTuning={onRemoveStringTuning}
          />
        )}
        onOpenInstrumentMenu={(part, index) =>
          instrumentMenuFor(
            part,
            menuArgs,
            moveMenuItems(instrumentIds, index, (from, to, after) =>
              instrumentOrder.move(instruments, from, to, after),
            ),
          )
        }
        onAddInstrument={() => setDoublingHostId(row.key)}
        onGoToMeasure={onGoToMeasure}
        footer={<PlayerActions row={row} rows={rows} onReorder={onReorderInstrument} onRemove={removePlayer} />}
      />
    );
  };

  return (
    <div className={styles.root}>
      <div className={styles.roster} ref={rosterRef}>
        <PanelScrollArea ref={listRef}>
          {score.parts.length === 0 ? (
            <InstrumentsEmptyState onAddEnsemble={onAddEnsemble} />
          ) : (
            <PerformerList
              rows={rows}
              expandedKey={expandedRow?.key}
              onToggle={(row) => setOpenedPlayer(expandedRow === row ? null : { key: row.key, fromStaff: false })}
              onOpenMenu={(row, index) =>
                playerMenuFor(row, menuArgs, moveMenuItems(playerIds, index, onReorderInstrument))
              }
              dragProps={(row) => playerDragProps(row.partIds, false)}
              renderDetails={renderPlayerDetails}
            />
          )}
        </PanelScrollArea>
      </div>
      {onAddInstrument && <AddPlayerWorkflow {...addPlayer} />}

      <ContextMenu state={contextMenu} onClose={() => setContextMenu(null)} />
      <InstrumentPickerDialog
        mode="double"
        open={doublingHostId !== null}
        playerName={(doublingHostId && findPerformerRow(rows, doublingHostId)?.name) || ""}
        onClose={() => setDoublingHostId(null)}
        onSelect={(instrument) => {
          if (doublingHostId) performerActions.addInstrumentToPlayer(doublingHostId, instrument.id);
          setDoublingHostId(null);
        }}
      />
      <ChangeInstrumentWorkflow workflow={changeInstrument} />
    </div>
  );
}

/** The read-only drum-kit mapping for a percussion part. */
function kitRowsFor(score: Score, part: Part) {
  if (!isPercussionPart(part)) return null;
  const index = score.parts.indexOf(part);
  return index < 0 ? null : (resolveDrumKitTarget(score, index)?.components ?? null);
}
