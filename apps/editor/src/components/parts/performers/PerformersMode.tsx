/**
 * Performers mode: the score's players, without regard to layout placement.
 *
 *   • List: one line per player (a native performer, or a single-instrument
 *     player with no performer object), with the instruments it holds as
 *     secondary text. Rows drag to reorder and have an actions menu.
 *   • Performer page: names, instruments and instrument-change labels.
 *   • Instrument page: type, names, transposition and tuning, and more.
 *
 * The open player's details expand below its row, so the list stays in view at any panel width.
 * Instrument pages drill in and return to the expanded player. When the score has no parts yet and
 * the host supplies `onAddEnsemble` (Setup mode), the empty state offers the
 * ensemble templates.
 */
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
import {
  buildPerformerRows,
  findPerformerRow,
  performerForStaff,
  resolvePerformersPage,
  type PerformerRow,
  type PerformersPage,
} from "./performerRows";
import { instrumentMenuFor, moveMenuItems, playerMenuFor, type PerformerMenuArgs } from "./performerMenus";
import { useInstrumentViewOrder } from "./instrumentViewOrder";
import { useAddPlayerWorkflow } from "./useAddPlayerWorkflow";
import { PerformerList } from "./PerformerList";
import { PerformerPage } from "./PerformerPage";
import { PlayerActions } from "./PlayerActions";
import { InstrumentPage } from "./InstrumentPage";
import { PageHeader } from "./PageHeader";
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
  const [page, setPage] = useState<PerformersPage>({ kind: "list" });
  const [openedFromStaff, setOpenedFromStaff] = useState(false);
  const rosterRef = useRef<HTMLDivElement>(null);
  const backRef = useRef<HTMLButtonElement>(null);
  const pendingFocus = useRef<"player" | "reveal" | "instrument" | "removed" | null>(null);
  const removedIndex = useRef(0);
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
  const view = score ? resolvePerformersPage(page, rows, score.parts) : ({ kind: "list" } as const);
  useImperativeHandle(
    staffNavigationRef,
    () => (partIds) => {
      const row = performerForStaff(rows, partIds);
      if (row) {
        pendingFocus.current = "reveal";
        setOpenedFromStaff(true);
        setPage({ kind: "performer", partId: row.key });
      }
    },
    [rows],
  );
  useLayoutEffect(() => {
    const target = pendingFocus.current;
    pendingFocus.current = null;
    if (target === "instrument") {
      backRef.current?.focus();
      return;
    }
    if (target === "removed") {
      const toggles = rosterRef.current?.querySelectorAll<HTMLElement>("[aria-expanded]") ?? [];
      toggles[Math.min(removedIndex.current, toggles.length - 1)]?.focus();
      return;
    }
    const expanded = rosterRef.current?.querySelector<HTMLElement>('[data-expanded="true"]');
    if (target === "player") expanded?.querySelector<HTMLElement>("[aria-expanded]")?.focus();
    // Following a staff click keeps focus in the score; just bring the player into view.
    if (target === "reveal") expanded?.scrollIntoView?.({ block: "nearest" });
  }, [page]);
  // Keep the full score available when following a staff click, so another staff can be selected.
  const highlighted = view.kind === "list" || openedFromStaff ? "" : view.row.partIds.join("\n");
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
    pendingFocus.current = "removed";
    setPage({ kind: "list" });
    performerActions.removePlayer(row.partIds);
  };
  const renderPlayerDetails = (row: PerformerRow) => {
    const instruments = instrumentOrder.orderedParts(row.parts);
    const instrumentIds = instruments.map((part) => part.id);
    return (
      <PerformerPage
        key={row.key}
        row={row}
        score={score}
        houseStyle={score.instrumentChangeStyle}
        instrumentName={instrumentName}
        instruments={instruments}
        onRename={(updates) => performerActions.renamePlayer(row.performerIndex ?? -1, updates)}
        onSetChangeLabels={(updates) => performerActions.setChangeLabels(row.performerIndex ?? -1, updates)}
        onOpenInstrument={(partId) => {
          pendingFocus.current = "instrument";
          setPage({ kind: "instrument", partId });
        }}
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
      {view.kind === "instrument" ? (
        <>
          <PageHeader
            title={instrumentName(view.part)}
            backLabel={`Back to ${view.row.name}`}
            backRef={backRef}
            onBack={() => {
              pendingFocus.current = "player";
              setPage({ kind: "performer", partId: view.row.key });
            }}
          />
          <PanelScrollArea key={view.part.id}>
            <InstrumentPage
              key={view.part.id}
              part={view.part}
              switches={view.row.switches}
              kitRows={kitRowsFor(score, view.part)}
              onUpdate={onPartUpdate}
              onChangeInstrument={changeInstrument.setPartId}
              onEditDrumKit={onEditDrumKit}
              onEditStringTuning={onEditStringTuning}
              onRemoveStringTuning={onRemoveStringTuning}
            />
          </PanelScrollArea>
        </>
      ) : (
        <>
          <div className={styles.roster} ref={rosterRef}>
            <PanelScrollArea ref={listRef}>
              {score.parts.length === 0 ? (
                <InstrumentsEmptyState onAddEnsemble={onAddEnsemble} />
              ) : (
                <PerformerList
                  rows={rows}
                  expandedKey={view.kind === "performer" ? view.row.key : undefined}
                  onToggle={(row) => {
                    setOpenedFromStaff(false);
                    setPage(
                      view.kind === "performer" && view.row.key === row.key
                        ? { kind: "list" }
                        : { kind: "performer", partId: row.key },
                    );
                  }}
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
        </>
      )}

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

/** The drum-kit mapping rows for a percussion part, shown read-only on its page. */
function kitRowsFor(score: Score, part: Part) {
  if (!isPercussionPart(part)) return null;
  const index = score.parts.indexOf(part);
  return index < 0 ? null : (resolveDrumKitTarget(score, index)?.components ?? null);
}
