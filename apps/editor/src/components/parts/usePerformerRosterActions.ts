import { useCallback } from "react";
import type { Performer, Score } from "@viritura/core";
import { addDoublingInstrument, removeInstrumentFromScore } from "../../score/instrumentMutations";
import { renamePerformer, setPerformerChangeLabels, type PerformerChangeLabels } from "../../score/performerRoster";

export interface PerformerRosterActions {
  /** Add a catalog instrument played by the player of `hostPartId`. */
  addInstrumentToPlayer: (hostPartId: string, instrumentId: string) => void;
  renamePlayer: (performerIndex: number, updates: Partial<Pick<Performer, "name" | "shortName">>) => void;
  setChangeLabels: (performerIndex: number, updates: Partial<PerformerChangeLabels>) => void;
  /** Remove every part the player plays. */
  removePlayer: (partIds: readonly string[]) => void;
}

/** Roster edits that act on a whole player (performer) rather than one part. */
export function usePerformerRosterActions(
  score: Score | null,
  updateScore: (score: Score) => void,
): PerformerRosterActions {
  const addInstrumentToPlayer = useCallback(
    (hostPartId: string, instrumentId: string) => {
      if (!score) return;
      const result = addDoublingInstrument(score, hostPartId, instrumentId);
      if (result) updateScore(result.score);
    },
    [score, updateScore],
  );
  const renamePlayer = useCallback(
    (performerIndex: number, updates: Partial<Pick<Performer, "name" | "shortName">>) => {
      if (score) updateScore(renamePerformer(score, performerIndex, updates));
    },
    [score, updateScore],
  );
  const setChangeLabels = useCallback(
    (performerIndex: number, updates: Partial<PerformerChangeLabels>) => {
      if (score) updateScore(setPerformerChangeLabels(score, performerIndex, updates));
    },
    [score, updateScore],
  );
  const removePlayer = useCallback(
    (partIds: readonly string[]) => {
      if (!score || partIds.length >= score.parts.length) return;
      updateScore(partIds.reduce((next, partId) => removeInstrumentFromScore(next, partId), score));
    },
    [score, updateScore],
  );
  return { addInstrumentToPlayer, renamePlayer, setChangeLabels, removePlayer };
}
