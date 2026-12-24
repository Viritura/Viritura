import { useCallback, useMemo, useState } from "react";
import type { Score } from "@viritura/core";
import type { CatalogInstrument } from "../../../score/InstrumentCatalog";
import { collectConductorScores, type ConductorScore } from "../../../score/ScoreMutations";
import type { AddPlayerWorkflowProps } from "./PerformerDialogs";

/** State for the "Add player" picker: the chosen instrument and the scores that should include it. */
export function useAddPlayerWorkflow(
  score: Score | null,
  onAddInstrument: ((instrumentId: string, targetLayoutIds?: readonly string[]) => void) | undefined,
): AddPlayerWorkflowProps {
  const [open, setOpen] = useState(false);
  const [pending, setPending] = useState<CatalogInstrument | null>(null);
  const [targetLayoutIds, setTargetLayoutIds] = useState<Set<string>>(new Set());
  const conductorScores = useMemo<ConductorScore[]>(() => (score ? collectConductorScores(score) : []), [score]);

  const onSelect = useCallback(
    (instrument: CatalogInstrument) => {
      setPending(instrument);
      setTargetLayoutIds(new Set(conductorScores.map((c) => c.layoutId)));
    },
    [conductorScores],
  );
  const onToggleTarget = useCallback((layoutId: string) => {
    setTargetLayoutIds((prev) => {
      const next = new Set(prev);
      if (next.has(layoutId)) next.delete(layoutId);
      else next.add(layoutId);
      return next;
    });
  }, []);
  const onClose = useCallback(() => {
    setOpen(false);
    setPending(null);
    setTargetLayoutIds(new Set());
  }, []);
  const onConfirm = useCallback(() => {
    if (!pending) return;
    onAddInstrument?.(pending.id, Array.from(targetLayoutIds));
    onClose();
  }, [pending, targetLayoutIds, onAddInstrument, onClose]);

  return {
    open,
    setOpen,
    onClose,
    onSelect,
    pendingInstrumentId: pending?.id ?? null,
    pendingInstrumentName: pending?.name ?? null,
    conductorScores,
    targetLayoutIds,
    onToggleTarget,
    onConfirm,
  };
}
