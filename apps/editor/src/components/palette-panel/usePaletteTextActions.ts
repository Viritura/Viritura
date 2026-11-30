import { useCallback, type MouseEvent } from "react";
import { generateId, plainTextContent, textContentFromPlain, type TextContent } from "@viritura/core";
import { toast } from "sonner";
import { produce } from "../../score/scoreClone";
import { resolveEventLocation, resolveFullMeasureRestLocation } from "../../score/ElementPath";
import { resolveCondensedEventTargets, resolveCondensedFullMeasureRestTargets } from "../../score/condensedWriteback";
import { dynamicStaffAtLocation } from "../../commands/dynamicStaff";
import { addMixedExpression } from "../../radialMenu/radialMenuActions";
import { useSelectionStore } from "../../store/selectionStore";
import { useDocumentStoreApi } from "../../store/DocumentContext";
import { setChordSymbolPopover } from "../../store/overlayStore";
import { resolveChordSymbolTarget } from "../../app/useAppKeyboardWiring";
import { beatPositionToFraction, eventBeatPosition } from "../../app/timedAnnotationPosition";
import { selectionSupports, EVENT_ACTION } from "../../store/selectionCapabilities";
import { signatureMeasureIndexFromSelection } from "../../commands/signatureCommands";
import { eventPositionFraction } from "../palette";
import type { PaletteInstructionEntry, PalettePromptState, PaletteUpdateScore } from "./types";

interface PaletteTextActionOptions {
  selectedScoreIndex: number;
  store: ReturnType<typeof useDocumentStoreApi>;
  updateScore: PaletteUpdateScore;
  openPrompt: (state: PalettePromptState) => void;
  openInstruction: (entry: PaletteInstructionEntry) => void;
}

export function usePaletteTextActions({
  selectedScoreIndex,
  store,
  updateScore,
  openPrompt,
  openInstruction,
}: PaletteTextActionOptions) {
  const handleAddChordSymbol = useCallback(() => {
    const state = store.getState();
    const score = state.workingScore ?? state.score;
    const selection = useSelectionStore.getState().selection;
    if (!score) return;
    setChordSymbolPopover(
      resolveChordSymbolTarget(score, selection, selectedScoreIndex, {
        x: window.innerWidth / 2,
        y: window.innerHeight / 2,
      }),
    );
  }, [selectedScoreIndex, store]);

  const handleAddSystemInstruction = useCallback(
    (event: MouseEvent<HTMLButtonElement>) => {
      const score = store.getState().score;
      const selection = useSelectionStore.getState().selection;
      if (!score) return;
      const measureIndex = signatureMeasureIndexFromSelection(selection, score);
      if (measureIndex === null || !score.global.measures[measureIndex]) {
        toast.warning("Select a note, rest, or bar before adding system text.");
        return;
      }
      const location = selection.kind === "single" ? resolveEventLocation(selection.elementId, score) : null;
      const fraction: [number, number] = location
        ? beatPositionToFraction(
            eventBeatPosition(
              score.parts[location.partIndex]!.measures[location.measureIndex]!.sequences[location.sequenceIndex]!,
              location,
            ),
          )
        : [0, 1];
      const bounds = event.currentTarget.getBoundingClientRect();
      openInstruction({
        measureIndex,
        position: { x: bounds.left + bounds.width / 2, y: bounds.bottom + 8 },
        instruction: {
          id: generateId(),
          text: [{ text: "" }],
          position: { fraction },
          placement: "above",
        },
      });
    },
    [openInstruction, store],
  );

  const handleSetRehearsalMark = useCallback(() => {
    const score = store.getState().score;
    const selection = useSelectionStore.getState().selection;
    if (!score) return;
    const measureIndex = signatureMeasureIndexFromSelection(selection, score);
    if (measureIndex === null) return;
    const current = (score.global.measures[measureIndex] as Record<string, unknown>)?.rehearsalMark as
      { text?: TextContent } | undefined;
    openPrompt({
      open: true,
      title: "Rehearsal mark",
      initialValue: current?.text ? plainTextContent(current.text) : "",
      type: "text",
      allowEmpty: true,
      onSubmit: (input) => {
        const nextScore = produce(score, (draft) => {
          const globalMeasure = draft.global.measures[measureIndex];
          if (!globalMeasure) return;
          if (!input.trim()) {
            delete (globalMeasure as Record<string, unknown>).rehearsalMark;
          } else {
            (globalMeasure as Record<string, unknown>).rehearsalMark = {
              text: textContentFromPlain(input.trim()),
            };
          }
        });
        if (nextScore !== score) updateScore(nextScore);
      },
    });
  }, [openPrompt, store, updateScore]);

  const handleAddStaffText = useCallback(() => {
    const score = store.getState().score;
    const selection = useSelectionStore.getState().selection;
    if (!score || selection.kind !== "single") return;
    const location = resolveEventLocation(selection.elementId, score);
    const fullMeasureRest = location ? null : resolveFullMeasureRestLocation(selection.elementId, score);
    if (!location && !fullMeasureRest) return;
    openPrompt({
      open: true,
      title: "Staff text",
      initialValue: "",
      type: "text",
      allowEmpty: false,
      onSubmit: (input) => {
        if (!input.trim()) return;
        const targets = location
          ? resolveCondensedEventTargets(score, selectedScoreIndex, location)
          : resolveCondensedFullMeasureRestTargets(score, selectedScoreIndex, fullMeasureRest!);
        const nextScore = produce(score, (draft) => {
          const fraction: [number, number] = location ? eventPositionFraction(score, location) : [0, 1];
          for (const target of targets) {
            const partMeasure = draft.parts[target.partIndex]?.measures[target.measureIndex];
            if (!partMeasure) continue;
            const staff = dynamicStaffAtLocation(score, target);
            partMeasure.expressions = [
              ...(partMeasure.expressions ?? []),
              {
                text: textContentFromPlain(input.trim()),
                position: { fraction },
                placement: "above",
                ...(staff !== undefined && { staff }),
              },
            ];
          }
        });
        if (nextScore !== score) updateScore(nextScore);
      },
    });
  }, [openPrompt, selectedScoreIndex, store, updateScore]);

  const handleAddExpression = useCallback(() => {
    const score = store.getState().score;
    const selection = useSelectionStore.getState().selection;
    if (!score || !selectionSupports(EVENT_ACTION, selection)) return;
    openPrompt({
      open: true,
      title: "Expression text",
      initialValue: "",
      type: "text",
      allowEmpty: false,
      onSubmit: (input) => {
        if (!input.trim()) return;
        const nextScore = addMixedExpression(
          score,
          selection,
          [{ type: "text", value: input.trim() }],
          selectedScoreIndex,
        );
        if (nextScore) updateScore(nextScore);
      },
    });
  }, [openPrompt, selectedScoreIndex, store, updateScore]);

  return {
    handleAddChordSymbol,
    handleAddSystemInstruction,
    handleSetRehearsalMark,
    handleAddStaffText,
    handleAddExpression,
  };
}
