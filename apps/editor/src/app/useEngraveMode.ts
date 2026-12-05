/**
 * useEngraveMode — composes the engrave-mode logic so it can run inside the
 * Write tree against the *single shared* `ScoreCanvas`.
 *
 * Engrave mode used to be a separate view (`EngraveView`) that mounted its
 * own `ScoreCanvas`, which meant switching Write ↔ Engrave reset scroll/zoom
 * and lost the canvas context. The hybrid model keeps Write's persistent
 * canvas mounted and simply re-targets it: this hook produces the engrave
 * adornments + interaction callbacks + chrome data, all keyed off the shared
 * view-state store and the shared `canvasRef`. `AppWorkspace` spreads the
 * result onto the same canvas / panels when engrave is active.
 *
 * The hook is always called (rules of hooks); its effects are inert in Write
 * mode because no marker/slur is ever selected there.
 */

import { useCallback, useEffect, useMemo, useState, type RefObject } from "react";
import type { Score, ScoreDefinition, SlurShape } from "@viritura/core";
import type { AutoHideEmptyStavesChange } from "../score/ScoreMutations";
import type {
  ScoreCanvasHandle,
  EngraveAdornments,
  EngraveBreakMarker,
  BarlineHit,
  EngraveClickModifiers,
  StaffEyeHit,
} from "../components/ScoreCanvas";
import {
  insertBreakInScore,
  clearBreakInScore,
  clearAllBreaksInScore,
  setAnnotationOffsetInScore,
} from "../score/ScoreMutations";
import { useSelectionActions } from "../store/selectionStore";
import { useStyleEditorStore } from "../components/modes/engrave/StyleEditor";
import { buildSystemRows } from "../components/modes/engrave/buildSystemRows";
import { breakTargetAfterBarline, markerMeasureBeforeBreak } from "../components/modes/engrave/breakTargets";
import {
  useEngraveContextRefs,
  useMarkerSelection,
  runEngraveMutation,
  useStaffVisibility,
  useSlurEditState,
  useAutoHideEmptyParts,
} from "../components/modes/engrave/hooks";
import {
  setScoreInstrumentNameDisplay,
  type InstrumentNameDisplaySettings,
} from "../components/parts/instrumentNameDisplay";

interface UseEngraveModeArgs {
  score: Score | null;
  selectedScoreIndex: number;
  setSelectedScoreIndex: (i: number) => void;
  updateScore: (next: Score) => void;
  canvasRef: RefObject<ScoreCanvasHandle | null>;
  /**
   * Whether Engrave mode is currently active. The hook is always called (rules
   * of hooks) so its Delete/Backspace marker listener stays mounted; this flag
   * lets it clear engrave selection on exit so a break can't be deleted from
   * Write mode via a stale marker selection.
   */
  active: boolean;
}

export interface EngraveMode {
  // ── Document ────────────────────────────────────────────────
  score: Score | null;

  // ── Canvas adornments + interaction ─────────────────────────
  engraveAdornments: EngraveAdornments;
  selectedMarkerId: string | null;
  selectedBreakKind: "system" | "page" | null;
  selectedBreakAfterMeasureNumber: number | undefined;
  hasLayoutOverrides: boolean;
  onBarlineClick: (hit: BarlineHit, mods: EngraveClickModifiers) => void;
  onMarkerClick: (markerId: string) => void;
  onEmptyClick: () => void;
  onStaffEyeClick: (hit: StaffEyeHit) => void;
  onSlurShapeEdit: (slurElementId: string, delta: SlurShape) => void;
  onSlurShapeReset: (slurElementId: string) => void;
  onSlurReanchor: (slurElementId: string, end: "start" | "end", newEventId: string) => void;
  onSlurSelectionChange: (slurElementId: string | null) => void;
  onTextExpressionOffsetEdit: (expressionElementId: string, delta: [number, number]) => void;

  // ── Left panel (scores) ─────────────────────────────────────
  scores: ScoreDefinition[];
  activeScoreIndex: number;
  setActiveScoreIndex: (i: number) => void;
  setExpandedSystem: (m: string | null) => void;

  // ── Selection tab (slur properties) ─────────────────────────
  slurId: string | null;
  slurShape: SlurShape | null;
  onSlurChange: (shape: SlurShape) => void;
  onSlurReset: () => void;
  onSlurDeselect: () => void;

  // ── Toolbar ─────────────────────────────────────────────────
  hasAnyHidden: boolean;
  handleResetAll: () => void;
  handleShowAllHidden: () => void;
  handleSetSelectedBreak: (kind: "system" | "page") => void;
  handleRemoveSelectedBreak: () => void;

  // ── Layout settings ─────────────────────────────────────────
  handleInstrumentNameDisplayChange: (settings: InstrumentNameDisplaySettings) => void;
  handleAutoHideEmptyPartsChange: (change: AutoHideEmptyStavesChange) => void;
}

function scoreHasLayoutOverrides(score: Score | null, scoreIndex: number): boolean {
  const definition = score?.scores?.[scoreIndex];
  return Boolean(definition?.layoutBreaks?.length || definition?.pages?.length);
}

export function useEngraveMode({
  score,
  selectedScoreIndex,
  setSelectedScoreIndex,
  updateScore,
  canvasRef,
  active,
}: UseEngraveModeArgs): EngraveMode {
  const [, setExpandedSystem] = useState<string | null>(null);

  const refs = useEngraveContextRefs(score, selectedScoreIndex, updateScore);
  const { scoreRef, activeScoreIndexRef, updateScoreRef } = refs;
  const { selectedMarkerId, setSelectedMarkerId } = useMarkerSelection(refs, selectedScoreIndex, active);
  const staffVis = useStaffVisibility(refs, score, selectedScoreIndex, canvasRef);
  const slur = useSlurEditState(refs, score);
  const handleAutoHideEmptyPartsChange = useAutoHideEmptyParts(refs);

  const { clearSelection } = useSelectionActions();

  // Clear Engrave-only selection on exit so global shortcuts cannot act on stale targets,
  // and return the side panel to Layout so the next visit starts there.
  useEffect(() => {
    if (!active) {
      setSelectedMarkerId(null);
      slur.setSelectedSlurId(null);
      clearSelection();
      useStyleEditorStore.getState().openLayout();
    }
  }, [active, setSelectedMarkerId, slur.setSelectedSlurId, clearSelection]);

  const scores: ScoreDefinition[] = useMemo(() => score?.scores ?? [], [score]);

  const systemRows = useMemo(
    () => (score ? buildSystemRows(score, selectedScoreIndex) : []),
    [score, selectedScoreIndex],
  );

  // For each authored break, draw a marker at the LAST measure of the
  // previous system. Resolved via the global measures list (0-based index).
  const measureIndexById = useMemo(() => {
    const m = new Map<string, number>();
    score?.global.measures.forEach((mm, i) => {
      if (mm.id) m.set(mm.id, i);
    });
    return m;
  }, [score]);

  const engraveMarkers: EngraveBreakMarker[] = useMemo(() => {
    if (!score) return [];
    const visibleMeasureIndices = canvasRef.current?.getDisplayList()?.measureBounds?.map((bounds) => bounds.index);
    const out: EngraveBreakMarker[] = [];
    for (const row of systemRows) {
      if (!row.isAuthored) continue;
      const startIdx = measureIndexById.get(row.measure);
      if (startIdx === undefined || startIdx <= 0) continue;
      out.push({
        measureIndex: markerMeasureBeforeBreak(score, selectedScoreIndex, startIdx, visibleMeasureIndices),
        kind: row.pageBreak ? "page" : "system",
        id: row.measure,
      });
    }
    return out;
  }, [score, systemRows, measureIndexById]);

  const handleInsertBreak = useCallback(
    (measure: string, kind: "system" | "page") => {
      const sc = scoreRef.current;
      if (!sc) return;
      updateScoreRef.current(insertBreakInScore(sc, activeScoreIndexRef.current, measure, kind));
    },
    [scoreRef, updateScoreRef, activeScoreIndexRef],
  );

  const handleResetAll = useCallback(() => {
    const sc = scoreRef.current;
    if (!sc) return;
    if (runEngraveMutation(() => updateScoreRef.current(clearAllBreaksInScore(sc, activeScoreIndexRef.current)))) {
      setExpandedSystem(null);
    }
  }, [scoreRef, updateScoreRef, activeScoreIndexRef]);

  const selectedBreakKind = useMemo(() => {
    if (!selectedMarkerId) return null;
    const row = systemRows.find((candidate) => candidate.measure === selectedMarkerId && candidate.isAuthored);
    return row ? (row.pageBreak ? "page" : "system") : null;
  }, [selectedMarkerId, systemRows]);
  const selectedBreakAfterMeasureNumber = useMemo(
    () => systemRows.find((candidate) => candidate.measure === selectedMarkerId)?.previousMeasureNumber,
    [selectedMarkerId, systemRows],
  );
  const selectedBoundaryMeasureIndex = useMemo(() => {
    if (!score || !selectedMarkerId) return undefined;
    const startIndex = measureIndexById.get(selectedMarkerId);
    if (startIndex === undefined || startIndex <= 0) return undefined;
    const visibleMeasureIndices = canvasRef.current?.getDisplayList()?.measureBounds?.map((bounds) => bounds.index);
    return markerMeasureBeforeBreak(score, selectedScoreIndex, startIndex, visibleMeasureIndices);
  }, [score, selectedMarkerId, selectedScoreIndex, measureIndexById, canvasRef]);
  const hasLayoutOverrides = scoreHasLayoutOverrides(score, selectedScoreIndex);

  const handleSetSelectedBreak = useCallback(
    (kind: "system" | "page") => {
      if (!selectedMarkerId) return;
      handleInsertBreak(selectedMarkerId, kind);
    },
    [selectedMarkerId, handleInsertBreak],
  );

  const handleRemoveSelectedBreak = useCallback(() => {
    if (!selectedMarkerId || !selectedBreakKind) return;
    const sc = scoreRef.current;
    if (!sc) return;
    runEngraveMutation(() =>
      updateScoreRef.current(clearBreakInScore(sc, activeScoreIndexRef.current, selectedMarkerId)),
    );
  }, [selectedMarkerId, selectedBreakKind, scoreRef, updateScoreRef, activeScoreIndexRef]);

  // Ctrl/Cmd+click on a barline = system break after that measure.
  // Shift+click on a barline = page break after that measure.
  const onBarlineClick = useCallback(
    (hit: BarlineHit, mods: EngraveClickModifiers) => {
      const sc = scoreRef.current;
      if (!sc) return;
      const visibleMeasureIndices = canvasRef.current?.getDisplayList()?.measureBounds?.map((bounds) => bounds.index);
      const targetMeasureId = breakTargetAfterBarline(
        sc,
        activeScoreIndexRef.current,
        hit.measureIndex,
        visibleMeasureIndices,
      );
      if (!targetMeasureId) return; // Can't break after the last visible measure
      setSelectedMarkerId(targetMeasureId);
      if (mods.shiftKey) {
        handleInsertBreak(targetMeasureId, "page");
      } else if (mods.ctrlKey || mods.metaKey) {
        handleInsertBreak(targetMeasureId, "system");
      }
    },
    [scoreRef, activeScoreIndexRef, canvasRef, handleInsertBreak, setSelectedMarkerId],
  );

  const onMarkerClick = useCallback(
    (markerId: string) => {
      setSelectedMarkerId((prev) => (prev === markerId ? null : markerId));
    },
    [setSelectedMarkerId],
  );

  const engraveAdornments: EngraveAdornments = useMemo(
    () => ({
      markers: engraveMarkers,
      selectedBoundaryMeasureIndex,
      // Hide staff-visibility affordances entirely when the score has fewer
      // than 2 parts in its base layout — nothing meaningful to hide/restore.
      staffEyeProvider: staffVis.hasMultipleParts ? staffVis.staffEyeProvider : undefined,
      ghostRailGroupProvider: staffVis.hasMultipleParts ? staffVis.ghostRailGroupProvider : undefined,
    }),
    [
      engraveMarkers,
      selectedBoundaryMeasureIndex,
      staffVis.hasMultipleParts,
      staffVis.staffEyeProvider,
      staffVis.ghostRailGroupProvider,
    ],
  );

  const onTextExpressionOffsetEdit = useCallback(
    (expressionElementId: string, delta: [number, number]) => {
      const sc = scoreRef.current;
      if (!sc) return;
      const next = setAnnotationOffsetInScore(sc, expressionElementId, delta);
      if (next !== sc) updateScoreRef.current(next);
    },
    [scoreRef, updateScoreRef],
  );

  const handleInstrumentNameDisplayChange = useCallback(
    (settings: InstrumentNameDisplaySettings) => {
      const current = scoreRef.current;
      if (!current?.scores?.[activeScoreIndexRef.current]) return;
      const updated = setScoreInstrumentNameDisplay(
        current.layouts ?? [],
        current.scores,
        activeScoreIndexRef.current,
        settings,
      );
      updateScoreRef.current({ ...current, layouts: updated.layouts, scores: updated.scores });
    },
    [scoreRef, activeScoreIndexRef, updateScoreRef],
  );

  return {
    score,
    engraveAdornments,
    selectedMarkerId,
    selectedBreakKind,
    selectedBreakAfterMeasureNumber,
    hasLayoutOverrides,
    onBarlineClick,
    onMarkerClick,
    onEmptyClick: useCallback(() => setSelectedMarkerId(null), [setSelectedMarkerId]),
    onStaffEyeClick: staffVis.handleStaffEyeClick,
    onSlurShapeEdit: slur.handleSlurShapeEdit,
    onSlurShapeReset: slur.handleSlurShapeReset,
    onSlurReanchor: slur.handleSlurReanchor,
    onSlurSelectionChange: slur.setSelectedSlurId,
    onTextExpressionOffsetEdit,

    scores,
    activeScoreIndex: selectedScoreIndex,
    setActiveScoreIndex: setSelectedScoreIndex,
    setExpandedSystem,

    slurId: slur.selectedSlurId,
    slurShape: slur.selectedSlurShape,
    onSlurChange: slur.handleSlurShapeReplace,
    onSlurReset: useCallback(() => {
      if (slur.selectedSlurId) slur.handleSlurShapeReset(slur.selectedSlurId);
    }, [slur]),
    onSlurDeselect: useCallback(() => slur.setSelectedSlurId(null), [slur]),

    hasAnyHidden: staffVis.hasAnyHidden,
    handleResetAll,
    handleShowAllHidden: staffVis.handleShowAllHidden,
    handleSetSelectedBreak,
    handleRemoveSelectedBreak,

    handleInstrumentNameDisplayChange,
    handleAutoHideEmptyPartsChange,
  };
}
