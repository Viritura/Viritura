import { useCallback, useMemo, useState } from "react";
import type { CSSProperties } from "react";
import { Button, ContextMenu, PanelFooter, PanelScrollArea, SectionLabel, type ContextMenuState } from "@viritura/ui";
import { InstrumentsEmptyState } from "./InstrumentsEmptyState";
import { performersOfPart, type Part, type PartDisplayInfo, type Score } from "@viritura/core";
import { buildPartDisplayMap } from "./partDisplayMap";
import { useDocumentStore } from "../../store/DocumentContext";
import { type CatalogInstrument } from "../../score/InstrumentCatalog";
import { collectConductorScores, type ConductorScore } from "../../score/ScoreMutations";
import { isPercussionPart } from "../../score/kitInput";
import { resolveDrumKitTarget } from "../../commands/drumKitCommands";
import type { PartListPanelProps } from "../PartListPanel";
import { usePartListDrumKit } from "./usePartListDrumKit";
import { usePartListStringTuning } from "./usePartListStringTuning";
import { useDragAutoscroll } from "../../hooks/useDragAutoscroll";
import { ConfirmationDialog } from "../ConfirmationDialog";
import { useChangeInstrument } from "./useChangeInstrument";
import { InstrumentPickerDialog } from "./InstrumentPickerDialog";
import { InstrumentRosterItem, type InstrumentRosterItemProps } from "./InstrumentRosterItem";
import { PerformerRosterGroup } from "./roster/PerformerRosterGroup";
import { useRosterDrag } from "./useRosterDrag";
import { createPlayerContextMenuHandler } from "./instrumentContextMenu";
import { usePerformerRosterActions } from "./usePerformerRosterActions";
import {
  buildPerformerRoster,
  performerDisplayName,
  performerPartEntryBars,
  performerShortDisplayName,
} from "../../score/performerRoster";

const INSTRUMENTS_NO_SCORE_STYLE: CSSProperties = {
  padding: 16,
  fontSize: "var(--type-small-size)",
  color: "var(--text-muted)",
};
const EMPTY_PARTS: readonly Part[] = [];
const INSTRUMENTS_ROOT_STYLE: CSSProperties = {
  display: "flex",
  flexDirection: "column",
  height: "100%",
  minHeight: 0,
};

/**
 * Instruments mode — manages the score's ensemble (the set of parts)
 * without regard to layout-tree placement.
 *
 *   • Top section: collapsible list of parts; click a row to expand
 *     inline name/short-name/transposition editor + remove button.
 *   • Bottom section: always-visible InstrumentCatalogPicker.
 *
 * When the score has no parts yet and the host supplies `onAddEnsemble`
 * (Setup mode), the empty state offers the ensemble templates that used to
 * be step 1 of the New Score wizard.
 */
export interface InstrumentsModeProps extends PartListPanelProps {
  /** Add every instrument of an ensemble template in one edit. */
  readonly onAddEnsemble?: (templateId: string) => void;
}

export function InstrumentsMode({
  onAddInstrument,
  onAddEnsemble,
  onRemoveInstrument,
  onReorderInstrument,
  onPartUpdate,
}: InstrumentsModeProps) {
  const score = useDocumentStore((s) => s.score);
  const updateScore = useDocumentStore((s) => s.updateScore);
  const [expandedPartId, setExpandedPartId] = useState<string | null>(null);
  const [showPicker, setShowPicker] = useState(false);
  /** Instrument chosen in the picker, awaiting score-inclusion selection. */
  const [pendingInst, setPendingInst] = useState<CatalogInstrument | null>(null);
  /** Layout ids of the multi-instrument scores that should include it. */
  const [targetLayoutIds, setTargetLayoutIds] = useState<Set<string>>(new Set());
  const [contextMenu, setContextMenu] = useState<ContextMenuState | null>(null);
  const { onEditDrumKit } = usePartListDrumKit(score);
  const { onEditStringTuning, onRemoveStringTuning } = usePartListStringTuning(score);
  const changeInstrument = useChangeInstrument({ score, updateScore, onAddInstrument });
  const conductorScores = useMemo<ConductorScore[]>(() => (score ? collectConductorScores(score) : []), [score]);
  // Auto-scroll the roster when a dragged part hovers near the top/bottom edge.
  const { ref: listRef } = useDragAutoscroll<HTMLDivElement>();
  // Resolve the drum-kit mapping rows for the expanded percussion part only,
  // so the row can show a read-only mapping preview in place of transposition.
  const expandedKitRows = useMemo(() => {
    if (!score || !expandedPartId) return null;
    const idx = score.parts.findIndex((p) => p.id === expandedPartId);
    if (idx < 0 || !isPercussionPart(score.parts[idx])) return null;
    return resolveDrumKitTarget(score, idx)?.components ?? null;
  }, [score, expandedPartId]);

  const partDisplayMap = useMemo(() => {
    return buildPartDisplayMap(score?.parts ?? []);
  }, [score]);
  const roster = useMemo(() => (score ? buildPerformerRoster(score) : []), [score]);
  const canRemove = (score?.parts.length ?? 0) > 1;
  const reorderable = !!onReorderInstrument && canRemove;
  const { dragPartId, dropTarget, setDragPartId, setDropTarget, handleDrop, playerDragProps } = useRosterDrag(
    score?.parts ?? EMPTY_PARTS,
    reorderable,
    onReorderInstrument,
  );
  const performerActions = usePerformerRosterActions(score, updateScore);
  /** The part whose player is getting another instrument, while the picker is open. */
  const [doublingHostId, setDoublingHostId] = useState<string | null>(null);
  const openDoublingPicker = useCallback((partId: string) => setDoublingHostId(partId), []);
  const handleAdd = useCallback(
    (inst: CatalogInstrument) => {
      setPendingInst(inst);
      setTargetLayoutIds(new Set(conductorScores.map((c) => c.layoutId)));
    },
    [conductorScores],
  );

  const handleToggleTarget = useCallback((layoutId: string) => {
    setTargetLayoutIds((prev) => {
      const next = new Set(prev);
      if (next.has(layoutId)) next.delete(layoutId);
      else next.add(layoutId);
      return next;
    });
  }, []);

  const handleConfirmAdd = useCallback(() => {
    if (!pendingInst) return;
    onAddInstrument?.(pendingInst.id, Array.from(targetLayoutIds));
    setShowPicker(false);
    setPendingInst(null);
    setTargetLayoutIds(new Set());
  }, [pendingInst, targetLayoutIds, onAddInstrument]);

  const handleCancelAdd = useCallback(() => {
    setPendingInst(null);
    setTargetLayoutIds(new Set());
  }, []);
  const closeAddDialog = useCallback(() => {
    setShowPicker(false);
    handleCancelAdd();
  }, [handleCancelAdd]);

  const handleToggle = useCallback((partId: string) => {
    setExpandedPartId((prev) => (prev === partId ? null : partId));
  }, []);

  if (!score) {
    return <div style={INSTRUMENTS_NO_SCORE_STYLE}>No score loaded.</div>;
  }

  const doublingHostName = doublingHostId ? playerNameOf(score, doublingHostId, partDisplayMap) : "";

  return (
    <div style={INSTRUMENTS_ROOT_STYLE}>
      {/* Parts list */}
      <PanelScrollArea ref={listRef}>
        {score.parts.length > 0 && <SectionLabel label="Instruments" />}
        {score.parts.length === 0 ? (
          <InstrumentsEmptyState onAddEnsemble={onAddEnsemble} />
        ) : (
          roster.map((entry) => {
            const itemProps = (part: Part, nested: boolean, detail?: string): InstrumentRosterItemProps => ({
              part,
              info: part.id ? partDisplayMap.get(part.id) : undefined,
              detail,
              expanded: !!part.id && expandedPartId === part.id,
              canRemove,
              reorderable: reorderable && !nested,
              dragPartId,
              dropTarget: nested ? null : dropTarget,
              kitRows: part.id === expandedPartId ? expandedKitRows : null,
              onToggle: () => part.id && handleToggle(part.id),
              onUpdate: onPartUpdate,
              onChangeInstrument: changeInstrument.setPartId,
              onEditDrumKit,
              onEditStringTuning,
              onRemoveStringTuning,
              onRemove: onRemoveInstrument,
              onAddDoubling: openDoublingPicker,
              onDrop: handleDrop,
              setDragPartId,
              setDropTarget,
              setContextMenu,
            });
            if (entry.kind === "part") {
              const { part } = entry;
              return <InstrumentRosterItem key={part.id ?? part.name} {...itemProps(part, false)} />;
            }
            const partIds = entry.parts.flatMap((part) => (part.id ? [part.id] : []));
            const entryBars = performerPartEntryBars(score, entry.performer);
            const displayName = performerDisplayName(entry.performer, score.parts);
            return (
              <PerformerRosterGroup
                key={`performer-${partIds.join("-")}`}
                performer={entry.performer}
                displayName={displayName}
                defaultName={performerDisplayName({ ...entry.performer, name: undefined }, score.parts)}
                defaultShortName={performerShortDisplayName({ ...entry.performer, shortName: undefined }, score.parts)}
                instrumentCount={entry.parts.length}
                onRename={(updates) => performerActions.renamePlayer(entry.performerIndex, updates)}
                onOpenMenu={createPlayerContextMenuHandler(
                  {
                    onAddInstrument: () => partIds[0] && openDoublingPicker(partIds[0]),
                    onRemovePlayer:
                      partIds.length < score.parts.length ? () => performerActions.removePlayer(partIds) : undefined,
                  },
                  setContextMenu,
                )}
                {...playerDragProps(
                  partIds,
                  partIds.some((id) => id === expandedPartId),
                )}
              >
                {entry.parts.map((part) => (
                  <InstrumentRosterItem
                    key={part.id ?? part.name}
                    {...itemProps(part, true, entryBarsLabel(part.id ? entryBars.get(part.id) : undefined))}
                  />
                ))}
              </PerformerRosterGroup>
            );
          })
        )}
      </PanelScrollArea>

      <ContextMenu state={contextMenu} onClose={() => setContextMenu(null)} />
      {onAddInstrument && (
        <AddInstrumentWorkflow
          open={showPicker}
          setOpen={setShowPicker}
          onClose={closeAddDialog}
          onSelect={handleAdd}
          pendingInstrumentId={pendingInst?.id ?? null}
          pendingInstrumentName={pendingInst?.name ?? null}
          conductorScores={conductorScores}
          targetLayoutIds={targetLayoutIds}
          onToggleTarget={handleToggleTarget}
          onConfirm={handleConfirmAdd}
        />
      )}
      <InstrumentPickerDialog
        mode="double"
        open={doublingHostId !== null}
        playerName={doublingHostName}
        onClose={() => setDoublingHostId(null)}
        onSelect={(instrument) => {
          if (doublingHostId) performerActions.addInstrumentToPlayer(doublingHostId, instrument.id);
          setDoublingHostId(null);
        }}
      />
      <ChangeInstrumentWorkflow workflow={changeInstrument} />
      <ConfirmationDialog
        open={changeInstrument.pending !== null}
        title={changeInstrument.pending?.analysis.allowed ? "Review instrument change" : "Add as a new instrument?"}
        message={
          changeInstrument.pending?.analysis.warning ??
          changeInstrument.pending?.analysis.reason ??
          "This instrument cannot safely replace the existing part."
        }
        confirmLabel={changeInstrument.pending?.analysis.allowed ? "Change Instrument" : "Add Instead"}
        onConfirm={changeInstrument.confirm}
        onCancel={changeInstrument.cancelConfirmation}
      />
    </div>
  );
}

/** "bar 1" or "bars 1, 20" for where a switching player takes up this instrument. */
function entryBarsLabel(bars: readonly number[] | undefined): string | undefined {
  if (!bars || bars.length === 0) return undefined;
  return `${bars.length === 1 ? "bar" : "bars"} ${bars.join(", ")}`;
}

function playerNameOf(score: Score, partId: string, displayMap: Map<string, PartDisplayInfo>): string {
  const performer = performersOfPart(score, partId)[0];
  if (performer) return performerDisplayName(performer, score.parts);
  return displayMap.get(partId)?.displayName ?? score.parts.find((part) => part.id === partId)?.name ?? partId;
}

function ChangeInstrumentWorkflow({ workflow }: { workflow: ReturnType<typeof useChangeInstrument> }) {
  return (
    <InstrumentPickerDialog
      mode="change"
      open={workflow.partId !== null}
      onClose={() => workflow.setPartId(null)}
      onSelect={workflow.select}
      onBlockedSelect={workflow.select}
      compatibility={workflow.compatibility}
    />
  );
}

function AddInstrumentWorkflow({
  open,
  setOpen,
  onClose,
  onSelect,
  pendingInstrumentName,
  pendingInstrumentId,
  conductorScores,
  targetLayoutIds,
  onToggleTarget,
  onConfirm,
}: {
  open: boolean;
  setOpen: (open: boolean) => void;
  onClose: () => void;
  onSelect: (instrument: CatalogInstrument) => void;
  pendingInstrumentName: string | null;
  pendingInstrumentId: string | null;
  conductorScores: readonly ConductorScore[];
  targetLayoutIds: ReadonlySet<string>;
  onToggleTarget: (layoutId: string) => void;
  onConfirm: () => void;
}) {
  return (
    <>
      <PanelFooter>
        <Button fullWidth size="sm" onClick={() => setOpen(true)}>
          Add instrument
        </Button>
      </PanelFooter>
      <InstrumentPickerDialog
        mode="add"
        open={open}
        onClose={onClose}
        onSelect={onSelect}
        pendingInstrumentId={pendingInstrumentId}
        pendingInstrumentName={pendingInstrumentName}
        conductorScores={conductorScores}
        targetLayoutIds={targetLayoutIds}
        onToggleTarget={onToggleTarget}
        onConfirm={onConfirm}
      />
    </>
  );
}
