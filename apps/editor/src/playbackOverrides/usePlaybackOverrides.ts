import { useCallback, useMemo } from "react";
import type { Score } from "@viritura/core";
import type { SelectionState } from "../store/selectionStore";
import { useViewStateStore } from "../store/viewStateStore";
import {
  setPlaybackOverride,
  summarizePlaybackOverrides,
  type PlaybackOverridePatch,
  type PlaybackOverrideSummary,
} from "./playbackOverrideCommands";

interface PlaybackOverridesArgs {
  score: Score | null;
  selection: SelectionState;
  updateScore: (score: Score) => void;
}

export interface PlaybackOverridesState {
  /** Shared values across the selected sounding events; null when none are selected. */
  summary: PlaybackOverrideSummary | null;
  apply: (patch: PlaybackOverridePatch) => void;
}

export function usePlaybackOverrides({ score, selection, updateScore }: PlaybackOverridesArgs): PlaybackOverridesState {
  const selectedScoreIndex = useViewStateStore((state) => state.selectedScoreIndex);
  const summary = useMemo(
    () => (score ? summarizePlaybackOverrides(score, selection, selectedScoreIndex) : null),
    [score, selection, selectedScoreIndex],
  );
  const apply = useCallback(
    (patch: PlaybackOverridePatch) => {
      if (!score) return;
      const next = setPlaybackOverride(score, selection, patch, selectedScoreIndex);
      if (next) updateScore(next);
    },
    [score, selection, selectedScoreIndex, updateScore],
  );
  return { summary, apply };
}
