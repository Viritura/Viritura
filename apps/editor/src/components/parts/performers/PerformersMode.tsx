/**
 * Performers mode: the score's players, without regard to layout placement.
 *
 *   • List: one line per player (a native performer, or a single-instrument
 *     player with no performer object), with the instruments it holds as
 *     secondary text. Rows drag to reorder and have an actions menu.
 *   • Performer page: names, instruments and instrument-change labels.
 *   • Instrument page: type, names, transposition and tuning, and more.
 *
 * At most one page is visible at a time. When the score has no parts yet and
 * the host supplies `onAddEnsemble` (Setup mode), the empty state offers the
 * ensemble templates.
 */
import { useEffect, useMemo, useState } from "react";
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
import { buildPerformerRows, findPerformerRow, resolvePerformersPage, type PerformersPage } from "./performerRows";
import { instrumentMenuFor, playerMenuFor, type PerformerMenuArgs } from "./performerMenus";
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
}

export function PerformersMode({
  onAddInstrument,
  onAddEnsemble,
  onRemoveInstrument,
  onReorderInstrument,
  onPartUpdate,
  onSelectedPartsChange,
  onGoToMeasure,
}: PerformersModeProps) {
  const score = useDocumentStore((s) => s.score);
  const updateScore = useDocumentStore((s) => s.updateScore);
  const [page, setPage] = useState<PerformersPage>({ kind: "list" });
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
  const displayMap = useMemo(() => buildPartDisplayMap(score?.parts ?? []), [score]);
  const parts = score?.parts ?? EMPTY_PARTS;
  const { playerDragProps } = useRosterDrag(parts, !!onReorderInstrument && parts.length > 1, onReorderInstrument);
  const view = score ? resolvePerformersPage(page, rows, score.parts) : ({ kind: "list" } as const);
  // Highlight the open player's staves on the canvas so the page and the engraving stay linked.
  const highlighted = view.kind === "list" ? "" : view.row.partIds.join("\n");
  useEffect(() => {
    if (!onSelectedPartsChange) return;
    onSelectedPartsChange(highlighted ? highlighted.split("\n") : []);
    return () => onSelectedPartsChange([]);
  }, [highlighted, onSelectedPartsChange]);

  if (!score) return <div className={styles.empty}>No score loaded.</div>;

  const menuArgs: PerformerMenuArgs = {
    score,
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

  return (
    <div className={styles.root}>
      {view.kind === "performer" && (
        <PageHeader title={view.row.name} backLabel="Back to performers" onBack={() => setPage({ kind: "list" })} />
      )}
      {view.kind === "instrument" && (
        <PageHeader
          title={instrumentName(view.part)}
          backLabel={`Back to ${view.row.name}`}
          onBack={() => setPage({ kind: "performer", partId: view.row.key })}
        />
      )}
      <PanelScrollArea ref={listRef}>
        {view.kind === "list" &&
          (score.parts.length === 0 ? (
            <InstrumentsEmptyState onAddEnsemble={onAddEnsemble} />
          ) : (
            <PerformerList
              rows={rows}
              onOpen={(row) => setPage({ kind: "performer", partId: row.key })}
              onOpenMenu={(row) => playerMenuFor(row, menuArgs)}
              dragProps={(row) => playerDragProps(row.partIds, false)}
            />
          ))}
        {view.kind === "performer" && (
          <PerformerPage
            row={view.row}
            score={score}
            houseStyle={score.instrumentChangeStyle}
            instrumentName={instrumentName}
            onRename={(updates) => performerActions.renamePlayer(view.row.performerIndex ?? -1, updates)}
            onSetChangeLabels={(updates) => performerActions.setChangeLabels(view.row.performerIndex ?? -1, updates)}
            onOpenInstrument={(partId) => setPage({ kind: "instrument", partId })}
            onOpenInstrumentMenu={(part) => instrumentMenuFor(part, menuArgs)}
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

      <ContextMenu state={contextMenu} onClose={() => setContextMenu(null)} />
      {view.kind === "list" && onAddInstrument && <AddPlayerWorkflow {...addPlayer} />}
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
