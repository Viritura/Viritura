import { useMemo } from "react";
import { toast } from "sonner";
import type { Score } from "@viritura/core";
import {
  editChordTrackText,
  moveChordTrackChord,
  pointChord,
  removeChordTrackChord,
  scoreTrackChords,
  useChordTrackEditor,
  type ChordTrackActions,
  type TrackPoint,
} from "@viritura/notation-controls";
import { latestPlaybackActions, usePlaybackState } from "@viritura/playback";
import type { DisplayList } from "@viritura/renderer";
import { useDocumentStore, useDocumentStoreApi } from "../../store/DocumentContext";
import { useSelectionActions } from "../../store/selectionStore";
import { useViewStateStore } from "../../store/viewStateStore";
import { useChordTrackSelection } from "./useChordTrackSelection";

/** Chord-track editing against the open document, with selection, history and audition. */
export function useChordTrackEditing(displayList: DisplayList) {
  const store = useDocumentStoreApi();
  // Note edits keep global measures, so the track does not re-render at edit start.
  const globalMeasures = useDocumentStore((state) => (state.workingScore ?? state.score)?.global.measures);
  const { selectElement, clearSelection } = useSelectionActions();
  const { previewChord } = latestPlaybackActions;
  const playbackStatus = usePlaybackState().status;
  const audition = useViewStateStore((state) => state.chordTrackAudition);
  const chords = useMemo(
    () => (globalMeasures ? scoreTrackChords({ global: { measures: globalMeasures } }) : []),
    [globalMeasures],
  );
  useChordTrackSelection(store);

  function currentScore(): Score | null {
    return store.getState().workingScore ?? store.getState().score;
  }

  function selectChord(current: Score, point: TrackPoint) {
    const chord = pointChord(scoreTrackChords(current), point);
    const bound = displayList.measureBounds?.find(
      (measure) =>
        measure.index === point.measureIndex && !measure.ghostStaff && !measure.isExpansion && !measure.isHidden,
    );
    if (chord?.elementId && bound) {
      selectElement(chord.elementId, {
        partIndex: bound.partIndex,
        staffIndex: bound.staffIndex,
        localStaffIndex: 0,
        measureIndex: point.measureIndex,
        sourceStaff: 1,
        chordTrack: true,
        chordPosition: chord.symbol.position,
      });
    } else clearSelection();
    return chord;
  }

  function auditionChord(current: Score, point: TrackPoint) {
    if (!audition || playbackStatus !== "stopped") return;
    const chord = pointChord(scoreTrackChords(current), point);
    if (chord)
      void previewChord(chord.symbol, current).catch((error: unknown) => {
        console.warn("[Audio] Chord-track audition failed", error);
      });
  }

  const actions: ChordTrackActions = {
    select(point, options) {
      const current = currentScore();
      if (!current) {
        toast.error(
          options.audition ? "No score is available for chord selection" : "No score is available for chord entry",
        );
        return false;
      }
      selectChord(current, point);
      if (options.audition) auditionChord(current, point);
      return true;
    },
    move(source, target) {
      const current = currentScore();
      if (!current) {
        toast.error("No score is available for moving chords");
        return;
      }
      try {
        const next = moveChordTrackChord(current, source, target);
        if (next !== current) {
          store.getState().updateScore(next, {
            start: Math.min(source.measureIndex, target.measureIndex),
            end: Math.max(source.measureIndex, target.measureIndex),
          });
          selectChord(next, target);
          auditionChord(next, target);
        }
      } catch (error: unknown) {
        console.error("Chord-track move failed", error);
        toast.error(error instanceof Error ? error.message : "Could not move the chord");
      }
    },
    commit(point, text) {
      const current = currentScore();
      if (!current) {
        toast.error("The chord-entry position is no longer available");
        return false;
      }
      try {
        const next = editChordTrackText(current, point, text);
        if (next !== current) {
          store.getState().updateScore(next, { start: point.measureIndex, end: point.measureIndex });
          auditionChord(next, point);
        }
        selectChord(next, point);
        return true;
      } catch (error: unknown) {
        console.error("Chord-track edit failed", error);
        toast.error(error instanceof Error ? error.message : "Could not edit the chord");
        return false;
      }
    },
    remove(point) {
      const current = currentScore();
      if (!current) {
        toast.error("No score is available for chord deletion");
        return false;
      }
      try {
        const next = removeChordTrackChord(current, point);
        if (next !== current)
          store.getState().updateScore(next, { start: point.measureIndex, end: point.measureIndex });
        clearSelection();
        return true;
      } catch (error: unknown) {
        console.error("Chord-track deletion failed", error);
        toast.error(error instanceof Error ? error.message : "Could not remove the chord");
        return false;
      }
    },
  };

  return useChordTrackEditor(globalMeasures, chords, actions);
}

export function trackBeatStep(score: Score, measureIndex: number): number {
  let time = { count: 4, unit: 4 };
  for (let index = 0; index <= measureIndex; index++) time = score.global.measures[index]?.time ?? time;
  return time.count > 3 && time.count % 3 === 0 && time.unit >= 8 ? 12 / time.unit : 4 / time.unit;
}
