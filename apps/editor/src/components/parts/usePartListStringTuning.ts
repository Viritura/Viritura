import { useCallback } from "react";
import type { Score } from "@viritura/core";
import { applyStringTuning, canEditStringTuning, partHasStringTuning } from "../../score/tablature";
import { useDocumentStoreApi } from "../../store/DocumentContext";
import { openStringTuningEditorForPart } from "../../store/stringTuningTargetStore";

export interface PartListStringTuning {
  /** True for tuned parts and catalog instruments that usually carry a tuning. */
  canEditStringTuningPartId: (partId: string) => boolean;
  /** Open the String Tuning editor targeting the given part. */
  onEditStringTuning: (partId: string) => void;
  /** Remove all tuning configurations from the given part. */
  onRemoveStringTuning: (partId: string) => void;
}

/** Per-part string tuning commands for the part list. */
export function usePartListStringTuning(score: Score | null | undefined): PartListStringTuning {
  const documentStore = useDocumentStoreApi();
  const canEditStringTuningPartId = useCallback(
    (partId: string) => canEditStringTuning(score?.parts.find((p) => p.id === partId)),
    [score],
  );
  const onEditStringTuning = useCallback(
    (partId: string) => {
      const idx = score?.parts.findIndex((p) => p.id === partId) ?? -1;
      if (idx >= 0) openStringTuningEditorForPart(idx);
    },
    [score],
  );
  const onRemoveStringTuning = useCallback(
    (partId: string) => {
      const state = documentStore.getState();
      const current = state.workingScore ?? state.score;
      if (!current) return;
      const partIndex = current.parts.findIndex((part) => part.id === partId);
      if (!partHasStringTuning(current.parts[partIndex])) return;
      state.updateScore(applyStringTuning(current, partIndex, { strings: null, assignStrings: false }));
    },
    [documentStore],
  );
  return { canEditStringTuningPartId, onEditStringTuning, onRemoveStringTuning };
}
