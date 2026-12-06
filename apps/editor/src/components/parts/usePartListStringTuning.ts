import { useCallback } from "react";
import type { Score } from "@viritura/core";
import { canEditStringTuning } from "../../score/tablature";
import { openStringTuningEditorForPart } from "../../store/stringTuningTargetStore";

export interface PartListStringTuning {
  /** True for tuned parts and catalog instruments that usually carry a tuning. */
  canEditStringTuningPartId: (partId: string) => boolean;
  /** Open the String Tuning editor targeting the given part. */
  onEditStringTuning: (partId: string) => void;
}

/** Per-part "Edit string tuning" command wiring, mirroring the percussion map command. */
export function usePartListStringTuning(score: Score | null | undefined): PartListStringTuning {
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
  return { canEditStringTuningPartId, onEditStringTuning };
}
