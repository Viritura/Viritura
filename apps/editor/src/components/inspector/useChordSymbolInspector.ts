import { compareChordSymbolPositions, transposeChordSymbol, type ChordSymbol, type Score } from "@viritura/core";
import { chordSymbolEdits } from "@viritura/notation-controls";
import { usePlaybackActions } from "@viritura/playback";
import type { NotationSelectionTarget } from "../../commands/notationInspectorCommands";
import { resolveChordSymbolSource } from "../../app/useAppKeyboardWiring";
import { produce } from "../../score/scoreClone";
import { useSelection, useSelectionStore, type SelectionState } from "../../store/selectionStore";
import { useViewStateStore } from "../../store/viewStateStore";
import { resolveDisplayTransposition } from "../../pitchContext";

interface Args {
  score: Score | null;
  target: NotationSelectionTarget | null;
  updateScore: (score: Score) => void;
}

function chordDisplayInterval(
  score: Score | null,
  scoreIndex: number,
  partIndex: number | undefined,
  measureIndex: number | undefined,
  chord: ChordSymbol | undefined,
) {
  if (!score || partIndex === undefined || measureIndex === undefined) return { halfSteps: 0, staffDistance: 0 };
  return (
    resolveDisplayTransposition(score, partIndex, measureIndex, chord?.position.fraction, scoreIndex)?.interval ?? {
      halfSteps: 0,
      staffDistance: 0,
    }
  );
}

function chordSelectionIdentity(
  score: Score | null,
  target: NotationSelectionTarget | null,
  selection: SelectionState,
) {
  const match = target?.elementId.match(/^(m(\d+)\/chord(\d+))(?:\/p\d+\/staff\d+)?$/);
  const canonicalId = match?.[1];
  const measureIndex = match ? Number(match[2]) : undefined;
  const fromTrack =
    selection.kind === "single" &&
    selection.elementId === target?.elementId &&
    selection.measureAnchor?.chordTrack === true;
  const trackPosition = fromTrack && selection.kind === "single" ? selection.measureAnchor?.chordPosition : undefined;
  const chordIndex =
    trackPosition && measureIndex !== undefined
      ? score?.global.measures[measureIndex]?.chordSymbols?.findIndex(
          (candidate) => compareChordSymbolPositions(candidate.position, trackPosition) === 0,
        )
      : match
        ? Number(match[3])
        : undefined;
  return { canonicalId, measureIndex, chordIndex, fromTrack };
}

export function useChordSymbolInspector({ score, target, updateScore }: Args) {
  const selectedScoreIndex = useViewStateStore((state) => state.selectedScoreIndex);
  const selectedPartIds = useViewStateStore((state) => state.selectedPartIds);
  const trackAudition = useViewStateStore((state) => state.chordTrackAudition);
  const selection = useSelection();
  useSelectionStore((state) => state.renderedStaffSources);
  const { previewChord } = usePlaybackActions();
  const { canonicalId, measureIndex, chordIndex, fromTrack } = chordSelectionIdentity(score, target, selection);
  const sourcePartIndex =
    score && measureIndex !== undefined
      ? resolveChordSymbolSource(
          score,
          selection.kind === "single" && selection.elementId === target?.elementId ? selection : { kind: "none" },
          selectedScoreIndex,
          measureIndex,
          selectedPartIds,
        )?.partIndex
      : undefined;
  const sourcePart = sourcePartIndex === undefined ? undefined : score?.parts[sourcePartIndex];
  const stored =
    measureIndex === undefined || chordIndex === undefined
      ? undefined
      : score?.global.measures[measureIndex]?.chordSymbols?.[chordIndex];
  const displayInterval = fromTrack
    ? { halfSteps: 0, staffDistance: 0 }
    : chordDisplayInterval(score, selectedScoreIndex, sourcePartIndex, measureIndex, stored);
  const chord = stored && sourcePart ? transposeChordSymbol(stored, displayInterval) : null;

  function commit(displayChord: ChordSymbol, audition = true) {
    if (!score || !stored || measureIndex === undefined || chordIndex === undefined) return;
    const concertChord = transposeChordSymbol(displayChord, {
      halfSteps: -displayInterval.halfSteps,
      staffDistance: -displayInterval.staffDistance,
    });
    if (JSON.stringify(concertChord) === JSON.stringify(stored)) return;
    const nextScore = produce(score, (draft) => {
      draft.global.measures[measureIndex]!.chordSymbols![chordIndex] = concertChord;
    });
    updateScore(nextScore);
    // Audio failures must not roll back an already committed notation edit.
    if (audition && (!fromTrack || trackAudition)) void previewChord(concertChord, nextScore).catch(() => {});
  }

  return {
    chord,
    canonicalId,
    sourcePart,
    editorKey: `${canonicalId}:${sourcePartIndex}:${displayInterval.halfSteps}:${displayInterval.staffDistance}`,
    ...chordSymbolEdits(chord, sourcePart?.id, commit),
  };
}
