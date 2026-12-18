import { useState } from "react";
import { useStore } from "zustand";
import { toast } from "sonner";
import type { HarpPedalTuning, Score } from "@viritura/core";
import { HarpPedalEntryPopover, harpPedalTextError } from "@viritura/notation-controls";
import { Button } from "@viritura/ui";
import type { DocumentStore } from "../store/documentStore";
import type { SelectionState } from "../store/selectionStore";
import { applyHarpPedalEdit, beginHarpPedalEdit, harpPedalEditError, removeHarpPedalEdit } from "./harpPedalEdits";
import { usePedalCalculation } from "./usePedalCalculation";
import { SolutionDialog } from "./SolutionDialog";
import { resolveHarpPedalTarget } from "./harpPedalTarget";
import styles from "./HarpPedalPopover.module.css";

interface Props {
  open: boolean;
  onClose: () => void;
  position: { x: number; y: number };
  store: DocumentStore;
  selection: SelectionState;
  updateScore: (score: Score) => void;
}

export function HarpPedalPopover(props: Props) {
  return props.open ? <HarpPedalPopoverSession {...props} /> : null;
}

function HarpPedalPopoverSession({ onClose, position, store, selection, updateScore }: Props) {
  const [anchorPosition] = useState(position);
  const [session] = useState(() => {
    const document = store.getState();
    const score = document.workingScore ?? document.score;
    const target = resolveHarpPedalTarget(score, selection);
    return score && target
      ? {
          edit: beginHarpPedalEdit(score, target),
          partId: score.parts[target.partIndex]!.id,
          generation: document.documentGeneration,
        }
      : null;
  });
  const score = useStore(store, (state) => state.workingScore ?? state.score);
  const generation = useStore(store, (state) => state.documentGeneration);
  const calculation = usePedalCalculation({
    store,
    target: session
      ? { partId: session.partId, partIndex: session.edit.target.partIndex, generation: session.generation }
      : null,
    updateScore,
    onClose,
  });
  const initialTuning = session?.edit.original?.tuning ?? session?.edit.inherited?.tuning;

  function conflict(current: Score | null, currentGeneration: number): string | null {
    if (!session) return "Select a position on a harp part.";
    if (currentGeneration !== session.generation) return "The score has changed. Close and reopen the pedal editor.";
    return harpPedalEditError(current, session.edit);
  }

  function validate(value: string): string | null {
    if (calculation.busy) return "Calculating harp pedal solutions";
    return harpPedalTextError(value) ?? conflict(score, generation);
  }

  function submit(tuning: HarpPedalTuning): boolean {
    const current = store.getState();
    const currentScore = current.workingScore ?? current.score;
    const error = conflict(currentScore, current.documentGeneration);
    if (error || !currentScore || !session) {
      toast.error(error ?? "Enter seven valid pedal positions.");
      return false;
    }
    updateScore(applyHarpPedalEdit(currentScore, session.edit, tuning));
    return true;
  }

  function remove(): void {
    const current = store.getState();
    const currentScore = current.workingScore ?? current.score;
    const error = conflict(currentScore, current.documentGeneration);
    if (error || !currentScore || !session) {
      toast.error(error ?? "The pedal setting could not be removed.");
      return;
    }
    updateScore(removeHarpPedalEdit(currentScore, session.edit));
    onClose();
  }

  const currentError = conflict(score, generation);
  return (
    <>
      <HarpPedalEntryPopover
        open={calculation.solutions === null}
        onClose={() => {
          calculation.cancel();
          onClose();
        }}
        onSubmit={submit}
        position={anchorPosition}
        initialTuning={initialTuning}
        validate={validate}
      >
        <Button
          size="sm"
          onClick={() => void calculation.calculate()}
          className={styles.auto}
          disabled={calculation.busy}
          aria-busy={calculation.busy}
        >
          Auto
        </Button>
        {session?.edit.original && (
          <Button size="sm" variant="danger" onClick={remove} disabled={currentError !== null || calculation.busy}>
            Remove setting
          </Button>
        )}
      </HarpPedalEntryPopover>
      <SolutionDialog
        solutions={calculation.solutions}
        selectedSolutionKind={calculation.selectedSolutionKind}
        score={score}
        partIndex={
          session?.partId
            ? (score?.parts.findIndex((part) => part.id === session.partId) ?? -1)
            : (session?.edit.target.partIndex ?? -1)
        }
        onSelect={calculation.setSelectedSolutionKind}
        onClose={calculation.cancel}
        onApply={calculation.apply}
      />
    </>
  );
}
