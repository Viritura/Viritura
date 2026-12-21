/**
 * Performers mode: the score's players, without regard to layout placement.
 *
 *   • List: one line per player (a native performer, or a single-instrument
 *     player with no performer object), with the instruments it holds as
 *     secondary text. Rows drag to reorder and have an actions menu.
 *   • Performer page: names, instruments and instrument-change labels.
 *   • Instrument page: type, names, transposition and tuning, and more.
 *
 * Wide panels keep the list beside the open detail page. When the score has no parts yet and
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
  type PerformersPage,
} from "./performerRows";
import { instrumentMenuFor, moveMenuItems, playerMenuFor, type PerformerMenuArgs } from "./performerMenus";
import { useInstrumentViewOrder } from "./instrumentViewOrder";
import { useAddPlayerWorkflow } from "./useAddPlayerWorkflow";
import { PerformerList } from "./PerformerList";
import { PerformerPage } from "./PerformerPage";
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
  const rosterPaneRef = useRef<HTMLDivElement>(null);
  const rosterTrigger = useRef<HTMLButtonElement>(null);
  const backRef = useRef<HTMLButtonElement>(null);
  const pendingFocus = useRef<"roster" | "detail" | "narrow-detail" | null>(null);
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
        setOpenedFromStaff(true);
        setPage({ kind: "performer", partId: row.key });
      }
    },
    [rows],
  );
  useLayoutEffect(() => {
    const target = pendingFocus.current;
    pendingFocus.current = null;
    const trigger = rosterTrigger.current;
    if (target === "roster") {
      (trigger?.isConnected ? trigger : rosterPaneRef.current?.querySelector("button"))?.focus();
    } else if (target === "detail" || (target === "narrow-detail" && trigger?.getClientRects().length === 0)) {
      backRef.current?.focus();
    }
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
  const instruments = view.kind === "performer" ? instrumentOrder.orderedParts(view.row.parts) : [];
  const instrumentIds = instruments.map((part) => part.id);

  return (
    <div className={styles.root}>
      <div className={styles.panes} data-has-detail={view.kind !== "list"} data-has-players={rows.length > 0}>
        <div className={styles.rosterPane} ref={rosterPaneRef}>
          <PanelScrollArea ref={listRef}>
            {score.parts.length === 0 ? (
              <InstrumentsEmptyState onAddEnsemble={onAddEnsemble} />
            ) : (
              <PerformerList
                rows={rows}
                activeKey={view.kind === "list" ? undefined : view.row.key}
                onOpen={(row, trigger) => {
                  rosterTrigger.current = trigger;
                  pendingFocus.current = "narrow-detail";
                  setOpenedFromStaff(false);
                  setPage({ kind: "performer", partId: row.key });
                }}
                onOpenMenu={(row, index) =>
                  playerMenuFor(row, menuArgs, moveMenuItems(playerIds, index, onReorderInstrument))
                }
                dragProps={(row) => playerDragProps(row.partIds, false)}
              />
            )}
          </PanelScrollArea>
          {onAddInstrument && <AddPlayerWorkflow {...addPlayer} />}
        </div>
        <div className={styles.detailPane}>
          {view.kind === "performer" && (
            <PageHeader
              title={view.row.name}
              backLabel="Back to performers"
              backRef={backRef}
              onBack={() => {
                pendingFocus.current = "roster";
                setPage({ kind: "list" });
              }}
            />
          )}
          {view.kind === "instrument" && (
            <PageHeader
              title={instrumentName(view.part)}
              backLabel={`Back to ${view.row.name}`}
              backRef={backRef}
              onBack={() => {
                pendingFocus.current = "detail";
                setPage({ kind: "performer", partId: view.row.key });
              }}
            />
          )}
          <PanelScrollArea key={page.kind === "list" ? page.kind : `${page.kind}:${page.partId}`}>
            {view.kind === "list" && <p className={styles.empty}>Select a player to view their instruments.</p>}
            {view.kind === "performer" && (
              <PerformerPage
                key={view.row.key}
                row={view.row}
                score={score}
                houseStyle={score.instrumentChangeStyle}
                instrumentName={instrumentName}
                instruments={instruments}
                onRename={(updates) => performerActions.renamePlayer(view.row.performerIndex ?? -1, updates)}
                onSetChangeLabels={(updates) =>
                  performerActions.setChangeLabels(view.row.performerIndex ?? -1, updates)
                }
                onOpenInstrument={(partId) => {
                  pendingFocus.current = "detail";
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
                onAddInstrument={() => setDoublingHostId(view.row.key)}
                onGoToMeasure={onGoToMeasure}
              />
            )}
            {view.kind === "instrument" && (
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
            )}
          </PanelScrollArea>
        </div>
      </div>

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
