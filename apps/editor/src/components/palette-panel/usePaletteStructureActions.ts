import { useCallback } from "react";
import { toast } from "sonner";
import type { Barline, Clef, Ending, TimeSignature } from "@viritura/core";
import {
  setBarline,
  setClef,
  setEnding,
  setKeySignature,
  setRepeatEnd,
  setRepeatStart,
  setTimeSignature,
} from "@viritura/core";
import {
  measureIndexFromElementId,
  measureRangeFromElementId,
  partIndexFromElementId,
  resolveInsertMeasureIndex,
  signatureMeasureIndexFromSelection,
} from "../../commands/signatureCommands";
import { toggleMeasureRepeatForSelection } from "../../commands/measureRepeatCommands";
import { resolveSelectionScope } from "../../store/selectionUtils";
import { useSelectionStore } from "../../store/selectionStore";
import { useDocumentStoreApi } from "../../store/DocumentContext";
import { sequenceContentBeats } from "../../commands/noteCommands";
import { resolveEventLocation } from "../../score/ElementPath";
import { insertEmptyMeasures } from "../../score/ScoreMutations";
import { parseTimeSignatureInputWithError } from "../palette";
import type { PaletteEditorState, PalettePromptState, PaletteUpdateScore } from "./types";

interface PaletteStructureActionOptions {
  store: ReturnType<typeof useDocumentStoreApi>;
  updateScore: PaletteUpdateScore;
  getEditorState: () => PaletteEditorState | null;
  openPrompt: (state: PalettePromptState) => void;
}

export function usePaletteStructureActions({
  store,
  updateScore,
  getEditorState,
  openPrompt,
}: PaletteStructureActionOptions) {
  const handleSetTimeSignature = useCallback(
    (time: TimeSignature) => {
      const score = store.getState().score;
      if (!score) return;
      const selection = useSelectionStore.getState().selection;
      const measureIndex = signatureMeasureIndexFromSelection(selection, score) ?? 0;
      updateScore(setTimeSignature(score, measureIndex, time));
    },
    [store, updateScore],
  );

  const handleCustomTimeSignature = useCallback(() => {
    const score = store.getState().score;
    if (!score) return;
    const selection = useSelectionStore.getState().selection;
    const targetMeasureIndex = signatureMeasureIndexFromSelection(selection, score) ?? 0;
    openPrompt({
      open: true,
      title: "Custom time signature",
      initialValue: "5/8",
      type: "text",
      allowEmpty: false,
      onSubmit: (input) => {
        const result = parseTimeSignatureInputWithError(input);
        if (!result.time) {
          toast.warning(result.error);
          return false;
        }
        const latestScore = store.getState().score;
        if (latestScore) updateScore(setTimeSignature(latestScore, targetMeasureIndex, result.time));
        return true;
      },
    });
  }, [openPrompt, store, updateScore]);

  const handleSetKeySignature = useCallback(
    (key: { fifths: number }) => {
      const score = store.getState().score;
      if (!score) return;
      const selection = useSelectionStore.getState().selection;
      const measureIndex = signatureMeasureIndexFromSelection(selection, score);
      if (measureIndex === null && selection.kind !== "none") {
        toast.warning("Select a measure before adding a key signature.");
        return;
      }
      updateScore(setKeySignature(score, measureIndex ?? 0, key));
    },
    [store, updateScore],
  );

  const handleSetBarline = useCallback(
    (barline: { type: string }) => {
      const editorState = getEditorState();
      if (!editorState) return;
      const selection = useSelectionStore.getState().selection;
      const measureIndex =
        selection.kind === "measure"
          ? Math.min(selection.startMeasure, selection.endMeasure)
          : (measureIndexFromElementId(editorState.elementId, editorState.score) ?? 0);
      updateScore(setBarline(editorState.score, measureIndex, barline as Barline));
    },
    [getEditorState, updateScore],
  );

  const handleSetClef = useCallback(
    (clef: { sign: string; staffPosition: number; octave?: number; glyph?: string }) => {
      const editorState = getEditorState();
      if (!editorState) return;
      const { score, elementId } = editorState;
      const measureIndex = measureIndexFromElementId(elementId, score) ?? 0;
      const partIndex = partIndexFromElementId(elementId, score) ?? 0;
      let position: { fraction: [number, number] } | undefined;
      const selection = useSelectionStore.getState().selection;
      if (selection.kind === "single") {
        const location = resolveEventLocation(selection.elementId, score);
        if (location) {
          const sequence =
            score.parts[location.partIndex]?.measures[location.measureIndex]?.sequences[location.sequenceIndex];
          if (sequence) {
            const beatOffset = sequence.content
              .slice(0, location.eventIndex)
              .reduce((sum, content) => sum + sequenceContentBeats(content), 0);
            if (beatOffset > 0) {
              let numerator = Math.round(beatOffset * 1024);
              let denominator = 4096;
              const gcd = (a: number, b: number): number => (b === 0 ? a : gcd(b, a % b));
              const divisor = gcd(Math.abs(numerator), denominator);
              numerator /= divisor;
              denominator /= divisor;
              position = { fraction: [numerator, denominator] };
            }
          }
        }
      }
      updateScore(setClef(score, measureIndex, partIndex, clef as Clef, position ? { position } : undefined));
    },
    [getEditorState, updateScore],
  );

  const barlineMeasureIndex = useCallback((): number | null => {
    const selection = useSelectionStore.getState().selection;
    if (selection.kind !== "single" || !selection.elementId) return null;
    const match = selection.elementId.match(/^m(\d+)\/barline$/);
    return match ? Number.parseInt(match[1]!, 10) : null;
  }, []);

  const handleSetRepeatStart = useCallback(
    (repeatStart: Record<string, unknown> | null) => {
      const editorState = getEditorState();
      if (!editorState) return;
      const rawBarlineIndex = barlineMeasureIndex();
      const measureIndex = rawBarlineIndex ?? measureIndexFromElementId(editorState.elementId, editorState.score) ?? 0;
      updateScore(setRepeatStart(editorState.score, measureIndex, repeatStart));
    },
    [barlineMeasureIndex, getEditorState, updateScore],
  );

  const handleSetRepeatEnd = useCallback(
    (repeatEnd: Record<string, unknown> | null) => {
      const editorState = getEditorState();
      if (!editorState) return;
      const measureIndex = measureIndexFromElementId(editorState.elementId, editorState.score) ?? 0;
      updateScore(setRepeatEnd(editorState.score, measureIndex, repeatEnd));
    },
    [getEditorState, updateScore],
  );

  const handleSetRepeatBoth = useCallback(() => {
    const editorState = getEditorState();
    if (!editorState) return;
    const rawBarlineIndex = barlineMeasureIndex();
    const endIndex =
      rawBarlineIndex !== null
        ? Math.max(0, rawBarlineIndex - 1)
        : (measureIndexFromElementId(editorState.elementId, editorState.score) ?? 0);
    const startIndex = rawBarlineIndex ?? measureIndexFromElementId(editorState.elementId, editorState.score) ?? 0;
    const withEnd = setRepeatEnd(editorState.score, endIndex, {});
    updateScore(setRepeatStart(withEnd, startIndex, {}));
  }, [barlineMeasureIndex, getEditorState, updateScore]);

  const handleToggleMeasureRepeat = useCallback(
    (number: 1 | 2 | 4) => {
      const score = store.getState().score;
      if (!score) return;
      const result = toggleMeasureRepeatForSelection(score, useSelectionStore.getState().selection, number);
      if (result.error) {
        toast.warning(result.error);
        return;
      }
      if (result.score !== score) updateScore(result.score);
    },
    [store, updateScore],
  );

  const handleSetEnding = useCallback(
    (ending: Ending | null) => {
      const editorState = getEditorState();
      if (!editorState) return;
      const selection = useSelectionStore.getState().selection;
      const scope = resolveSelectionScope(selection, editorState.score);
      const range = scope
        ? { start: scope.startMeasure, end: scope.endMeasure }
        : measureRangeFromElementId(editorState.elementId, editorState.score);
      if (!range) {
        toast.warning("Select a note, rest, or measure range to apply an ending.");
        return;
      }
      const endingToSet = ending === null ? null : { ...ending, duration: range.end - range.start + 1 };
      updateScore(setEnding(editorState.score, range.start, endingToSet));
    },
    [getEditorState, updateScore],
  );

  const handleAddBars = useCallback(() => {
    const score = store.getState().score;
    if (!score) return;
    const insertAt = resolveInsertMeasureIndex(getEditorState()?.elementId ?? null, score);
    openPrompt({
      open: true,
      title: "Add bars",
      initialValue: "1",
      type: "number",
      allowEmpty: false,
      onSubmit: (input) => {
        const count = Number(input);
        if (!Number.isInteger(count) || count < 1 || count > 999) return;
        const nextScore = insertEmptyMeasures(score, insertAt, count);
        if (nextScore !== score) updateScore(nextScore);
      },
    });
  }, [getEditorState, openPrompt, store, updateScore]);

  return {
    handleSetTimeSignature,
    handleCustomTimeSignature,
    handleSetKeySignature,
    handleSetBarline,
    handleSetClef,
    handleSetRepeatStart,
    handleSetRepeatEnd,
    handleSetRepeatBoth,
    handleToggleMeasureRepeat,
    handleSetEnding,
    handleAddBars,
  };
}
