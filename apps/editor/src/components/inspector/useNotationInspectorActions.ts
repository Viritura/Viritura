import { markPerformance } from "@viritura/renderer";
import { useCallback, useMemo, useRef } from "react";
import {
  setBarline,
  setRepeatStart,
  setRepeatEnd,
  type Barline as BarlineModel,
  type DynamicGroup,
  type MeasureRepeat,
  type MeasureRepeatDisplayNumber,
  type MultiStaffPlacement,
  type NoteValueBase,
  type RehearsalMark,
  type MarkerText,
  type Score,
  type ScorePatch,
  type SystemText,
  type Tempo,
  type Swing,
  type ResolvedTempoSwing,
  resolveTempoSwing,
  withTempoSwing,
  withTempoText,
  type TextContent,
  type TextExpression,
  type StaffTextFramePresentation,
} from "@viritura/core";
import { produce } from "../../score/scoreClone";
import { resolveTargetContent } from "../../score/contentTarget";
import { navigationMarker, navigationMarkerKind, type NavigationMarkerKind } from "./markerText";
import { useDynamicGroupHandlers, type DynamicGroupHandlers } from "./useDynamicGroupHandlers";
import { setClefHiddenForSelection } from "../../commands/clefCommands";
import {
  setAnnotationOffsetAxisInScore,
  setAnnotationAvoidCollisionsInScore,
  resetAnnotationPlacementInScore,
} from "../../score/annotationOffsetMutations";
import type { NotationSelectionTarget } from "../../commands/notationInspectorCommands";
import {
  setNoteAccidentalDisplay,
  setNoteAccidentalDisplayMode,
  type AccidentalDisplayMode,
  type AccidentalEnclosureSymbolValue,
} from "../../commands/noteCommands";
import {
  setTrillAccidental,
  setTrillExtensionVisible,
  planSetTrillAccidental,
} from "../../commands/articulationCommands";
import { setEventNotehead, getEventNotehead } from "../../commands/drumKitCommands";
import type { NoteheadShape } from "@viritura/core";
import type { SlashNotation } from "@viritura/core";
import { hiddenRestPlaceholderId, setRestHiddenInScore, setRestStaffPositionInScore } from "../../score/ScoreMutations";
import { useSelectionActions } from "../../store/selectionStore";

interface SelectionArgs {
  score: Score | null;
  target: NotationSelectionTarget | null;
  updateScore: (s: Score) => void;
  commitPatches?: (patches: readonly ScorePatch[]) => void;
}

function selectedDirectionText(score: Score, target: NotationSelectionTarget): TextExpression | SystemText | undefined {
  if (target.elementType === "system-text" && target.systemTextId !== undefined) {
    return score.global.measures[target.measureIndex]?.systemText?.find((text) => text.id === target.systemTextId);
  }
  const match = target.elementType.match(/^expr(\d+)$/);
  return match
    ? score.parts[target.partIndex]?.measures[target.measureIndex]?.expressions?.[Number(match[1])]
    : undefined;
}

export interface MeasureRepeatHandlers {
  isMeasureRepeatSelected: boolean;
  selectedMeasureRepeat: MeasureRepeat | null;
  handleDisplayNumberChange: (value: MeasureRepeatDisplayNumber) => void;
  handleCounterEnabledChange: (enabled: boolean) => void;
  handleCounterCountChange: (count: number) => void;
  handleCounterPlacementChange: (placement: MultiStaffPlacement) => void;
}

export function useRestPositionHandlers({ score, target, updateScore }: SelectionArgs) {
  const currentPosition = target && score ? selectedRestPosition(score, target) : undefined;
  const positionRef = useRef(currentPosition);
  positionRef.current = currentPosition;

  const setPosition = useCallback(
    (staffPosition: number | null) => {
      if (!score || !target || target.sequenceIndex === undefined || target.eventIndex === undefined) return;
      positionRef.current = staffPosition ?? undefined;
      const nextScore = setRestStaffPositionInScore(
        score,
        {
          partIndex: target.partIndex,
          measureIndex: target.measureIndex,
          sequenceIndex: target.sequenceIndex,
          eventIndex: target.eventIndex,
          tupletIndex: target.tupletIndex,
          graceContainerIndex: target.graceContainerIndex,
        },
        staffPosition,
      );
      if (nextScore !== score) updateScore(nextScore);
    },
    [score, target, updateScore],
  );

  return {
    setRestPositionMode: (mode: "auto" | "explicit") => setPosition(mode === "auto" ? null : 0),
    setRestPosition: (staffPosition: number) => {
      if (Number.isInteger(staffPosition)) setPosition(staffPosition);
    },
    moveRest: (amount: number) => {
      setPosition((positionRef.current ?? 0) + amount);
    },
    resetRestPosition: () => setPosition(null),
  };
}

export function useRestVisibilityHandler({ score, target, updateScore }: SelectionArgs) {
  const { selectElement } = useSelectionActions();
  return useCallback(
    (hidden: boolean) => {
      if (!score || !target || target.sequenceIndex === undefined || target.eventIndex === undefined) return;
      const location = {
        partIndex: target.partIndex,
        measureIndex: target.measureIndex,
        sequenceIndex: target.sequenceIndex,
        eventIndex: target.eventIndex,
        tupletIndex: target.tupletIndex,
        contentPath: target.contentPath,
      };
      const nextScore = setRestHiddenInScore(score, location, hidden);
      if (nextScore === score) return;
      updateScore(nextScore);
      if (hidden) selectElement(hiddenRestPlaceholderId(location));
    },
    [score, selectElement, target, updateScore],
  );
}

function selectedContent(score: Score, target: NotationSelectionTarget) {
  const { sequenceIndex, eventIndex } = target;
  if (sequenceIndex === undefined || eventIndex === undefined) return undefined;
  return resolveTargetContent(score, { ...target, sequenceIndex, eventIndex }, { tremolo: true, nested: true });
}

function selectedRestPosition(score: Score, target: NotationSelectionTarget): number | undefined {
  if (target.sequenceIndex === undefined || target.eventIndex === undefined) return undefined;
  const sequence = score.parts[target.partIndex]?.measures[target.measureIndex]?.sequences[target.sequenceIndex];
  if (!sequence) return undefined;
  const container =
    target.graceContainerIndex !== undefined
      ? sequence.content[target.graceContainerIndex]
      : target.tupletIndex !== undefined
        ? sequence.content[target.tupletIndex]
        : undefined;
  const event =
    container?.type === "grace" || container?.type === "tuplet" || container?.type === "tremolo"
      ? container.content[target.eventIndex]
      : sequence.content[target.eventIndex];
  return event?.type === "event" ? event.rest?.staffPosition : undefined;
}

export function useMeasureRepeatHandlers({ score, target, updateScore }: SelectionArgs): MeasureRepeatHandlers {
  const isMeasureRepeatSelected = target?.elementType === "measurerepeat";
  const selectedMeasureRepeat = useMemo<MeasureRepeat | null>(() => {
    if (!isMeasureRepeatSelected || !score || !target) return null;
    return score.parts[target.partIndex]?.measures[target.measureIndex]?.measureRepeat ?? null;
  }, [isMeasureRepeatSelected, score, target]);

  const mutateMeasureRepeat = useCallback(
    (mutate: (repeat: MeasureRepeat) => void) => {
      if (!isMeasureRepeatSelected || !score || !target) return;
      const nextScore = produce(score, (draft) => {
        const repeat = draft.parts[target.partIndex]?.measures[target.measureIndex]?.measureRepeat;
        if (repeat) mutate(repeat);
      });
      if (nextScore !== score) updateScore(nextScore);
    },
    [isMeasureRepeatSelected, score, target, updateScore],
  );

  return {
    isMeasureRepeatSelected,
    selectedMeasureRepeat,
    handleDisplayNumberChange: (value) =>
      mutateMeasureRepeat((repeat) => {
        repeat.displayNumber = value === "auto" ? undefined : value;
      }),
    handleCounterEnabledChange: (enabled) =>
      mutateMeasureRepeat((repeat) => {
        repeat.counter = enabled ? (repeat.counter ?? { count: 2 }) : undefined;
      }),
    handleCounterCountChange: (count) => {
      if (!Number.isFinite(count) || count < 1) return;
      mutateMeasureRepeat((repeat) => {
        repeat.counter = { ...(repeat.counter ?? {}), count: Math.floor(count) };
      });
    },
    handleCounterPlacementChange: (placement) =>
      mutateMeasureRepeat((repeat) => {
        repeat.counter = { ...(repeat.counter ?? { count: 2 }), placement };
      }),
  };
}

export interface TempoHandlers {
  isTempoSelected: boolean;
  selectedTempo: Tempo | null;
  effectiveSwing: ResolvedTempoSwing | null;
  handleTempoSwingChange: (swing: Swing | undefined) => void;
  handleTempoTextChange: (text: TextContent) => void;
  handleTempoShowTextChange: (checked: boolean) => void;
  handleTempoShowMetronomeChange: (checked: boolean) => void;
  handleTempoBpmChange: (value: number) => void;
  handleTempoValueBaseChange: (base: NoteValueBase) => void;
  handleTempoDotsChange: (dots: number) => void;
  handleTempoOffsetChange: (axis: 0 | 1, value: number) => void;
  handleTempoOffsetReset: () => void;
  handleTempoAvoidCollisionsChange: (avoid: boolean) => void;
}

export function useTempoHandlers({ score, target, updateScore }: SelectionArgs): TempoHandlers {
  const tempoMatch = target?.elementType.match(/^tempo(\d+)$/);
  const isTempoSelected = tempoMatch !== null && tempoMatch !== undefined;

  const selectedTempo = useMemo<Tempo | null>(() => {
    if (!isTempoSelected || !score || !target) return null;
    const tempoIdx = parseInt(tempoMatch![1]!, 10);
    return score.global.measures[target.measureIndex]?.tempos?.[tempoIdx] ?? null;
  }, [isTempoSelected, score, target, tempoMatch]);

  const mutateTempo = useCallback(
    (fn: (tempo: Tempo) => Tempo | null | void) => {
      if (!score || !target || !tempoMatch) return;
      const tempoIdx = parseInt(tempoMatch[1]!, 10);
      const nextScore = produce(score, (draft) => {
        const tempos = draft.global.measures[target.measureIndex]?.tempos;
        const tempo = tempos?.[tempoIdx];
        if (!tempo || !tempos) return;
        const replacement = fn(tempo);
        if (replacement === null) tempos.splice(tempoIdx, 1);
        else if (replacement !== undefined) tempos[tempoIdx] = replacement;
      });
      if (nextScore !== score) updateScore(nextScore);
    },
    [score, target, tempoMatch, updateScore],
  );

  // Manual-placement handlers delegate to the shared annotation-offset
  // mutations keyed off the selected tempo's element id.
  const handleTempoOffsetChange = useCallback(
    (axis: 0 | 1, value: number) => {
      if (!score || !target) return;
      markPerformance("viritura:input-event");
      const nextScore = setAnnotationOffsetAxisInScore(score, target.elementId, axis, value);
      if (nextScore !== score) updateScore(nextScore);
    },
    [score, target, updateScore],
  );
  const handleTempoOffsetReset = useCallback(() => {
    if (!score || !target) return;
    markPerformance("viritura:input-event");
    const nextScore = resetAnnotationPlacementInScore(score, target.elementId);
    if (nextScore !== score) updateScore(nextScore);
  }, [score, target, updateScore]);
  const handleTempoAvoidCollisionsChange = useCallback(
    (avoid: boolean) => {
      if (!score || !target) return;
      markPerformance("viritura:input-event");
      const nextScore = setAnnotationAvoidCollisionsInScore(score, target.elementId, avoid);
      if (nextScore !== score) updateScore(nextScore);
    },
    [score, target, updateScore],
  );

  return {
    isTempoSelected,
    selectedTempo,
    effectiveSwing:
      selectedTempo && score && target && tempoMatch
        ? resolveTempoSwing(score.global.measures, target.measureIndex, Number(tempoMatch[1]))
        : null,
    handleTempoSwingChange: (swing: Swing | undefined) => {
      if (!score || !target || !tempoMatch) return;
      const tempoIndex = Number(tempoMatch[1]);
      const nextScore = produce(score, (draft) => {
        const tempos = draft.global.measures[target.measureIndex]?.tempos;
        const selected = tempos?.[tempoIndex];
        if (!tempos || !selected) return;
        const replacement = withTempoSwing(selected, swing);
        if (replacement) tempos[tempoIndex] = replacement;
        else tempos.splice(tempoIndex, 1);
      });
      if (nextScore !== score) updateScore(nextScore);
    },
    handleTempoTextChange: (text: TextContent) => {
      markPerformance("viritura:input-event");
      mutateTempo((tempo) => withTempoText(tempo, text));
    },
    handleTempoShowTextChange: (checked: boolean) =>
      mutateTempo((tempo) => {
        tempo.showText = checked ? undefined : false;
      }),
    handleTempoShowMetronomeChange: (checked: boolean) =>
      mutateTempo((tempo) => {
        tempo.showMetronomeMark = checked ? undefined : false;
      }),
    handleTempoBpmChange: (value: number) => {
      if (!Number.isFinite(value) || value <= 0) return;
      const clamped = Math.min(999, value);
      mutateTempo((tempo) => {
        if (tempo.bpm !== undefined) tempo.bpm = clamped;
      });
    },
    handleTempoValueBaseChange: (base: NoteValueBase) =>
      mutateTempo((tempo) => {
        if (tempo.value !== undefined) tempo.value = { ...tempo.value, base };
      }),
    handleTempoDotsChange: (dots: number) =>
      mutateTempo((tempo) => {
        if (tempo.value !== undefined) tempo.value = { ...tempo.value, dots: dots > 0 ? dots : undefined };
      }),
    handleTempoOffsetChange,
    handleTempoOffsetReset,
    handleTempoAvoidCollisionsChange,
  };
}

export interface DirectionTextHandlers extends DynamicGroupHandlers {
  isDynamicSelected: boolean;
  selectedDynamic: DynamicGroup | null;
  isExpressionSelected: boolean;
  isSystemTextSelected: boolean;
  selectedExpression: TextExpression | SystemText | null;
  /** The selected part-level expression; system text has no staff or voice attachment. */
  selectedPartExpression: TextExpression | null;
  handleExpressionTextChange: (text: import("@viritura/core").TextContent) => void;
  handleExpressionFrameChange: (frame: StaffTextFramePresentation | undefined) => void;
  handleExpressionPlacementChange: (placement: MultiStaffPlacement | undefined) => void;
  handleExpressionStaffChange: (staff: number | undefined) => void;
  handleExpressionVoiceChange: (voice: string | undefined) => void;
  isRehearsalSelected: boolean;
  selectedRehearsal: RehearsalMark | null;
  handleRehearsalTextChange: (text: import("@viritura/core").TextContent) => void;
  selectedMarker: { kind: NavigationMarkerKind; text: MarkerText | null } | null;
  handleMarkerTextChange: (text: MarkerText | null) => void;
  /** Generic manual-placement handlers keyed off the selected element id;
   *  shared by expression, dynamic, and rehearsal sections. */
  handleAnnotationOffsetChange: (axis: 0 | 1, value: number) => void;
  handleAnnotationOffsetReset: () => void;
  handleAnnotationAvoidCollisionsChange: (avoid: boolean) => void;
}

export function useDirectionTextHandlers({ score, target, updateScore }: SelectionArgs): DirectionTextHandlers {
  const dynamicMatch = target?.elementType.match(/^(?:dyn|hairpin)(.+)$/);
  const isDynamicSelected = dynamicMatch !== null && dynamicMatch !== undefined;
  const expressionMatch = target?.elementType.match(/^expr(\d+)$/);
  const isSystemTextSelected = target?.elementType === "system-text" && target.systemTextId !== undefined;
  const isExpressionSelected = (expressionMatch !== null && expressionMatch !== undefined) || isSystemTextSelected;
  const isRehearsalSelected = target?.elementType === "rehearsal";
  const markerKind = navigationMarkerKind(target?.elementType);

  const selectedDynamic = useMemo<DynamicGroup | null>(() => {
    if (!isDynamicSelected || !score || !target) return null;
    const groupId = dynamicMatch![1]!;
    return (
      score.parts[target.partIndex]?.measures[target.measureIndex]?.dynamics?.find((group) => group.id === groupId) ??
      null
    );
  }, [isDynamicSelected, score, target, dynamicMatch]);

  const selectedExpression = useMemo<TextExpression | SystemText | null>(() => {
    if (!isExpressionSelected || !score || !target) return null;
    return selectedDirectionText(score, target) ?? null;
  }, [isExpressionSelected, score, target]);
  const selectedPartExpression = useMemo<TextExpression | null>(() => {
    if (!expressionMatch || !score || !target) return null;
    return (
      score.parts[target.partIndex]?.measures[target.measureIndex]?.expressions?.[Number(expressionMatch[1])] ?? null
    );
  }, [expressionMatch, score, target]);

  const selectedRehearsal = useMemo<RehearsalMark | null>(() => {
    if (!isRehearsalSelected || !score || !target) return null;
    return score.global.measures[target.measureIndex]?.rehearsalMark ?? null;
  }, [isRehearsalSelected, score, target]);

  const selectedMarker = useMemo(() => {
    if (!markerKind || !score || !target) return null;
    const marker = navigationMarker(score.global.measures[target.measureIndex], markerKind);
    return marker ? { kind: markerKind, text: marker.text ?? null } : null;
  }, [markerKind, score, target]);

  const updateSelectedDynamic = useCallback(
    (update: (dynamic: DynamicGroup) => void) => {
      if (!score || !target || !dynamicMatch) return;
      markPerformance("viritura:input-event");
      const groupId = dynamicMatch[1]!;
      const nextScore = produce(score, (draft) => {
        const dynamic = draft.parts[target.partIndex]?.measures[target.measureIndex]?.dynamics?.find(
          (group) => group.id === groupId,
        );
        if (dynamic) update(dynamic as DynamicGroup);
      });
      if (nextScore !== score) updateScore(nextScore);
    },
    [score, target, dynamicMatch, updateScore],
  );

  const dynamicHandlers = useDynamicGroupHandlers(updateSelectedDynamic);

  const handleExpressionTextChange = useCallback(
    (text: import("@viritura/core").TextContent) => {
      if (!score || !target || (!expressionMatch && !isSystemTextSelected)) return;
      markPerformance("viritura:input-event");
      const nextScore = produce(score, (draft) => {
        const expression = selectedDirectionText(draft, target);
        if (!expression) return;
        expression.text = text;
      });
      if (nextScore !== score) updateScore(nextScore);
    },
    [score, target, expressionMatch, isSystemTextSelected, updateScore],
  );

  const handleExpressionFrameChange = useCallback(
    (frame: StaffTextFramePresentation | undefined) => {
      if (!score || !target || (!expressionMatch && !isSystemTextSelected)) return;
      const nextScore = produce(score, (draft) => {
        const expression = selectedDirectionText(draft, target);
        if (!expression) return;
        if (frame) expression.frame = frame;
        else delete expression.frame;
      });
      if (nextScore !== score) updateScore(nextScore);
    },
    [score, target, expressionMatch, isSystemTextSelected, updateScore],
  );

  const updateSelectedPartExpression = useCallback(
    (update: (expression: TextExpression) => void) => {
      if (!score || !target || !expressionMatch) return;
      const expressionIndex = Number(expressionMatch[1]);
      const nextScore = produce(score, (draft) => {
        const expression = draft.parts[target.partIndex]?.measures[target.measureIndex]?.expressions?.[expressionIndex];
        if (expression) update(expression);
      });
      if (nextScore !== score) updateScore(nextScore);
    },
    [score, target, expressionMatch, updateScore],
  );
  const handleExpressionPlacementChange = useCallback(
    (placement: MultiStaffPlacement | undefined) =>
      updateSelectedPartExpression((expression) => {
        if (placement) expression.placement = placement;
        else delete expression.placement;
      }),
    [updateSelectedPartExpression],
  );
  const handleExpressionStaffChange = useCallback(
    (staff: number | undefined) =>
      updateSelectedPartExpression((expression) => {
        if (staff === undefined) delete expression.staff;
        else expression.staff = staff;
      }),
    [updateSelectedPartExpression],
  );
  const handleExpressionVoiceChange = useCallback(
    (voice: string | undefined) =>
      updateSelectedPartExpression((expression) => {
        if (voice === undefined) delete expression.voice;
        else expression.voice = voice;
      }),
    [updateSelectedPartExpression],
  );

  // Manual-placement handlers are generic across every movable annotation
  // (expression, dynamic, tempo, rehearsal); they key off the selected element
  // id and delegate to the shared annotation-offset mutations.
  const handleAnnotationOffsetChange = useCallback(
    (axis: 0 | 1, value: number) => {
      if (!score || !target) return;
      markPerformance("viritura:input-event");
      const nextScore = setAnnotationOffsetAxisInScore(score, target.elementId, axis, value);
      if (nextScore !== score) updateScore(nextScore);
    },
    [score, target, updateScore],
  );

  const handleAnnotationOffsetReset = useCallback(() => {
    if (!score || !target) return;
    markPerformance("viritura:input-event");
    const nextScore = resetAnnotationPlacementInScore(score, target.elementId);
    if (nextScore !== score) updateScore(nextScore);
  }, [score, target, updateScore]);

  const handleAnnotationAvoidCollisionsChange = useCallback(
    (avoid: boolean) => {
      if (!score || !target) return;
      markPerformance("viritura:input-event");
      const nextScore = setAnnotationAvoidCollisionsInScore(score, target.elementId, avoid);
      if (nextScore !== score) updateScore(nextScore);
    },
    [score, target, updateScore],
  );

  const handleRehearsalTextChange = useCallback(
    (text: import("@viritura/core").TextContent) => {
      if (!score || !target || !isRehearsalSelected) return;
      markPerformance("viritura:input-event");
      const nextScore = produce(score, (draft) => {
        const mark = draft.global.measures[target.measureIndex]?.rehearsalMark;
        if (!mark) return;
        mark.text = text;
      });
      if (nextScore !== score) updateScore(nextScore);
    },
    [score, target, isRehearsalSelected, updateScore],
  );

  const handleMarkerTextChange = useCallback(
    (text: MarkerText | null) => {
      if (!score || !target || !markerKind) return;
      markPerformance("viritura:input-event");
      const nextScore = produce(score, (draft) => {
        const marker = navigationMarker(draft.global.measures[target.measureIndex], markerKind);
        if (!marker) return;
        if (text) marker.text = text;
        else delete marker.text;
      });
      if (nextScore !== score) updateScore(nextScore);
    },
    [score, target, markerKind, updateScore],
  );

  return {
    isDynamicSelected,
    selectedDynamic,
    ...dynamicHandlers,
    isExpressionSelected,
    isSystemTextSelected,
    selectedExpression,
    selectedPartExpression,
    handleExpressionTextChange,
    handleExpressionFrameChange,
    handleExpressionPlacementChange,
    handleExpressionStaffChange,
    handleExpressionVoiceChange,
    isRehearsalSelected,
    selectedRehearsal,
    handleRehearsalTextChange,
    selectedMarker,
    handleMarkerTextChange,
    handleAnnotationOffsetChange,
    handleAnnotationOffsetReset,
    handleAnnotationAvoidCollisionsChange,
  };
}

export interface BarlineHandlers {
  currentBarlineType: string;
  hasRepeatStart: boolean;
  hasRepeatEnd: boolean;
  repeatEndTimes: number;
  handleBarlineTypeChange: (type: string) => void;
  handleToggleRepeatStart: () => void;
  handleToggleRepeatEnd: () => void;
  handleRepeatEndTimesChange: (times: number) => void;
}

export function useBarlineHandlers(
  { score, target, updateScore }: SelectionArgs,
  isBarlineSelected: boolean,
): BarlineHandlers {
  const barlineRawMeasureIdx = useMemo(() => {
    if (!isBarlineSelected || !target) return null;
    return target.measureIndex;
  }, [isBarlineSelected, target]);
  const barlinePropertyIdx = barlineRawMeasureIdx != null ? Math.max(0, barlineRawMeasureIdx - 1) : null;
  const repeatStartIdx = barlineRawMeasureIdx;
  const repeatEndIdx = barlinePropertyIdx;

  const currentBarlineType = useMemo(() => {
    if (barlinePropertyIdx == null || !score) return "regular";
    return score.global.measures[barlinePropertyIdx]?.barline?.type ?? "regular";
  }, [barlinePropertyIdx, score]);
  const hasRepeatStart = useMemo(() => {
    if (repeatStartIdx == null || !score) return false;
    return !!score.global.measures[repeatStartIdx]?.repeatStart;
  }, [repeatStartIdx, score]);
  const hasRepeatEnd = useMemo(() => {
    if (repeatEndIdx == null || !score) return false;
    return !!score.global.measures[repeatEndIdx]?.repeatEnd;
  }, [repeatEndIdx, score]);
  const repeatEndTimes = useMemo(() => {
    if (repeatEndIdx == null || !score) return 2;
    return score.global.measures[repeatEndIdx]?.repeatEnd?.times ?? 2;
  }, [repeatEndIdx, score]);

  const handleBarlineTypeChange = useCallback(
    (type: string) => {
      if (barlinePropertyIdx == null || !score) return;
      updateScore(setBarline(score, barlinePropertyIdx, { type } as BarlineModel));
    },
    [barlinePropertyIdx, score, updateScore],
  );
  const handleToggleRepeatStart = useCallback(() => {
    if (repeatStartIdx == null || !score) return;
    updateScore(setRepeatStart(score, repeatStartIdx, hasRepeatStart ? null : {}));
  }, [repeatStartIdx, score, hasRepeatStart, updateScore]);
  const handleToggleRepeatEnd = useCallback(() => {
    if (repeatEndIdx == null || !score) return;
    updateScore(setRepeatEnd(score, repeatEndIdx, hasRepeatEnd ? null : {}));
  }, [repeatEndIdx, score, hasRepeatEnd, updateScore]);
  const handleRepeatEndTimesChange = useCallback(
    (times: number) => {
      if (repeatEndIdx == null || !score) return;
      const clamped = Math.max(2, Math.min(32, times));
      updateScore(setRepeatEnd(score, repeatEndIdx, clamped === 2 ? {} : { times: clamped }));
    },
    [repeatEndIdx, score, updateScore],
  );

  return {
    currentBarlineType,
    hasRepeatStart,
    hasRepeatEnd,
    repeatEndTimes,
    handleBarlineTypeChange,
    handleToggleRepeatStart,
    handleToggleRepeatEnd,
    handleRepeatEndTimesChange,
  };
}

export interface ClefHandlers {
  clefHidden: boolean;
  handleClefHiddenChange: (hidden: boolean) => void;
}

export function useClefHandlers({ score, target, updateScore }: SelectionArgs, isClefSelected: boolean): ClefHandlers {
  const clefHidden = useMemo(() => {
    if (!isClefSelected || !target || !score) return false;
    const clef = score.parts[target.partIndex]?.measures[target.measureIndex]?.clefs?.[target.clefIndex ?? 0]?.clef;
    return clef?.hide === true;
  }, [isClefSelected, target, score]);

  const handleClefHiddenChange = useCallback(
    (hidden: boolean) => {
      if (!target || !score) return;
      const nextScore = setClefHiddenForSelection(score, target, hidden);
      if (nextScore !== score) updateScore(nextScore);
    },
    [target, score, updateScore],
  );

  return { clefHidden, handleClefHiddenChange };
}

export interface AccidentalAndTrillHandlers {
  handleAccidentalDisplayModeChange: (mode: AccidentalDisplayMode) => void;
  handleAccidentalEnclosureChange: (symbol: AccidentalEnclosureSymbolValue | null) => void;
  handleTrillAccidentalChange: (accidental: -1 | 0 | 1 | null) => () => void;
  handleTrillExtensionVisibleChange: (visible: boolean) => void;
  canEnableTrillExtension: boolean;
}

function accidentalTargetParams(target: NotationSelectionTarget) {
  return {
    partIndex: target.partIndex,
    measureIndex: target.measureIndex,
    sequenceIndex: target.sequenceIndex!,
    eventIndex: target.eventIndex!,
    tupletIndex: target.tupletIndex,
    noteIndex: target.noteIndex,
  };
}

function accidentalTargetNote(score: Score, target: NotationSelectionTarget) {
  if (target.sequenceIndex === undefined || target.eventIndex === undefined) return null;
  const sequence = score.parts[target.partIndex]?.measures[target.measureIndex]?.sequences[target.sequenceIndex];
  if (!sequence) return null;
  const container = target.tupletIndex === undefined ? null : sequence.content[target.tupletIndex];
  const event =
    container?.type === "tuplet" ? container.content[target.eventIndex] : sequence.content[target.eventIndex];
  if (!event || event.type !== "event" || !event.notes?.length) return null;
  return event.notes[target.noteIndex ?? 0] ?? null;
}

export function useAccidentalAndTrillHandlers({
  score,
  target,
  updateScore,
  commitPatches,
}: SelectionArgs): AccidentalAndTrillHandlers {
  const canEnableTrillExtension = useMemo(() => {
    if (!score || !target || target.sequenceIndex === undefined || target.eventIndex === undefined) return false;
    const event = selectedContent(score, target);
    return event?.type === "event" && event.id !== undefined;
  }, [score, target]);

  const handleAccidentalDisplayModeChange = useCallback(
    (mode: AccidentalDisplayMode) => {
      if (!score || !target || target.sequenceIndex === undefined || target.eventIndex === undefined) return;
      const nextScore = produce(score, (draft) => {
        setNoteAccidentalDisplayMode(draft, accidentalTargetParams(target), mode);
      });
      if (nextScore !== score) updateScore(nextScore);
    },
    [score, target, updateScore],
  );

  const handleAccidentalEnclosureChange = useCallback(
    (symbol: AccidentalEnclosureSymbolValue | null) => {
      if (!score || !target || target.sequenceIndex === undefined || target.eventIndex === undefined) return;
      const note = accidentalTargetNote(score, target);
      if (!note) return;
      if (symbol === null && !note.accidentalDisplay) return;
      const nextScore = produce(score, (draft) => {
        setNoteAccidentalDisplay(draft, {
          ...accidentalTargetParams(target),
          ...(symbol === null ? {} : { show: true, force: true }),
          enclosureSymbol: symbol,
        });
      });
      if (nextScore !== score) updateScore(nextScore);
    },
    [score, target, updateScore],
  );

  const handleTrillAccidentalChange = useCallback(
    (accidental: -1 | 0 | 1 | null) => () => {
      if (!score || !target || target.sequenceIndex === undefined || target.eventIndex === undefined) return;
      const { partIndex, measureIndex, sequenceIndex, eventIndex } = target;
      // Fast path: dispatch via patches when commitPatches is wired and the
      // planner resolves. Falls back to the slow mutator otherwise.
      if (commitPatches) {
        const patches = planSetTrillAccidental(score, partIndex, measureIndex, sequenceIndex, eventIndex, accidental);
        if (patches && patches.length > 0) {
          commitPatches(patches);
          return;
        }
      }
      const nextScore = produce(score, (draft) => {
        setTrillAccidental(draft, partIndex, measureIndex, sequenceIndex, eventIndex, accidental);
      });
      if (nextScore !== score) updateScore(nextScore);
    },
    [score, target, updateScore, commitPatches],
  );

  const handleTrillExtensionVisibleChange = useCallback(
    (visible: boolean) => {
      if (!score || !target || target.sequenceIndex === undefined || target.eventIndex === undefined) return;
      const nextScore = produce(score, (draft) => {
        setTrillExtensionVisible(
          draft,
          target.partIndex,
          target.measureIndex,
          target.sequenceIndex!,
          target.eventIndex!,
          visible,
          target.tupletIndex,
        );
      });
      if (nextScore !== score) updateScore(nextScore);
    },
    [score, target, updateScore],
  );

  return {
    handleAccidentalDisplayModeChange,
    handleAccidentalEnclosureChange,
    handleTrillAccidentalChange,
    handleTrillExtensionVisibleChange,
    canEnableTrillExtension,
  };
}

export interface NoteheadHandler {
  /** Current notehead of the selected event, or null when no event is selected. */
  notehead: NoteheadShape | null;
  handleNoteheadChange: (shape: NoteheadShape) => void;
  slashNotation: SlashNotation | undefined;
  handleSlashNotationChange: (mode: SlashNotation) => void;
}

export function useNoteheadHandler({ score, target, updateScore }: SelectionArgs): NoteheadHandler {
  const notehead = useMemo<NoteheadShape | null>(() => {
    if (!score || !target || target.sequenceIndex === undefined || target.eventIndex === undefined) return null;
    return getEventNotehead(score, {
      partIndex: target.partIndex,
      measureIndex: target.measureIndex,
      sequenceIndex: target.sequenceIndex,
      eventIndex: target.eventIndex,
      tupletIndex: target.tupletIndex,
    });
  }, [score, target]);

  const handleNoteheadChange = useCallback(
    (shape: NoteheadShape) => {
      if (!score || !target || target.sequenceIndex === undefined || target.eventIndex === undefined) return;
      const result = setEventNotehead(score, {
        partIndex: target.partIndex,
        measureIndex: target.measureIndex,
        sequenceIndex: target.sequenceIndex,
        eventIndex: target.eventIndex,
        tupletIndex: target.tupletIndex,
        notehead: shape,
      });
      if (result && result !== score) updateScore(result);
    },
    [score, target, updateScore],
  );

  const content = score && target ? selectedContent(score, target) : undefined;
  const slashNotation =
    content?.type === "event" &&
    content.notes?.length &&
    content.notes.every((note) => note.notehead?.shape === "slash")
      ? (content.notes?.find((note) => note.notehead?.shape === "slash")?.notehead?._x?.viritura?.slashNotation ??
        "rhythm")
      : undefined;
  const handleSlashNotationChange = useCallback(
    (mode: SlashNotation) => {
      if (!score || !target) return;
      const nextScore = produce(score, (draft) => {
        const event = selectedContent(draft, target);
        if (event?.type !== "event") return;
        for (const note of event.notes ?? []) {
          if (note.notehead?.shape !== "slash") continue;
          note.notehead._x = {
            ...note.notehead._x,
            viritura: { ...note.notehead._x?.viritura, slashNotation: mode },
          };
        }
      });
      if (nextScore !== score) updateScore(nextScore);
    },
    [score, target, updateScore],
  );
  return { notehead, handleNoteheadChange, slashNotation, handleSlashNotationChange };
}
