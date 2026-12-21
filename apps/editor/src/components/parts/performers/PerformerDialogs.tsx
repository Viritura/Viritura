import { Button, PanelFooter } from "@viritura/ui";
import type { CatalogInstrument } from "../../../score/InstrumentCatalog";
import type { ConductorScore } from "../../../score/ScoreMutations";
import { ConfirmationDialog } from "../../ConfirmationDialog";
import { InstrumentPickerDialog } from "../InstrumentPickerDialog";
import type { useChangeInstrument } from "../useChangeInstrument";

/** Replace an instrument from the catalog, confirming when the swap needs review. */
export function ChangeInstrumentWorkflow({ workflow }: { workflow: ReturnType<typeof useChangeInstrument> }) {
  const pending = workflow.pending;
  return (
    <>
      <InstrumentPickerDialog
        mode="change"
        open={workflow.partId !== null}
        onClose={() => workflow.setPartId(null)}
        onSelect={workflow.select}
        onBlockedSelect={workflow.select}
        compatibility={workflow.compatibility}
      />
      <ConfirmationDialog
        open={pending !== null}
        title={pending?.analysis.allowed ? "Review instrument change" : "Add as a new instrument?"}
        message={
          pending?.analysis.warning ??
          pending?.analysis.reason ??
          "This instrument cannot safely replace the existing part."
        }
        confirmLabel={pending?.analysis.allowed ? "Change Instrument" : "Add Instead"}
        onConfirm={workflow.confirm}
        onCancel={workflow.cancelConfirmation}
      />
    </>
  );
}

export interface AddPlayerWorkflowProps {
  open: boolean;
  setOpen: (open: boolean) => void;
  onClose: () => void;
  onSelect: (instrument: CatalogInstrument) => void;
  pendingInstrumentName: string | null;
  pendingInstrumentId: string | null;
  conductorScores: readonly ConductorScore[];
  targetLayoutIds: ReadonlySet<string>;
  onToggleTarget: (layoutId: string) => void;
  onConfirm: () => void;
}

/** "Add player" footer: picks an instrument for a new player and the scores that include it. */
export function AddPlayerWorkflow({
  open,
  setOpen,
  onClose,
  onSelect,
  pendingInstrumentName,
  pendingInstrumentId,
  conductorScores,
  targetLayoutIds,
  onToggleTarget,
  onConfirm,
}: AddPlayerWorkflowProps) {
  return (
    <>
      <PanelFooter>
        <Button fullWidth size="sm" onClick={() => setOpen(true)}>
          Add player
        </Button>
      </PanelFooter>
      <InstrumentPickerDialog
        mode="add"
        open={open}
        onClose={onClose}
        onSelect={onSelect}
        pendingInstrumentId={pendingInstrumentId}
        pendingInstrumentName={pendingInstrumentName}
        conductorScores={conductorScores}
        targetLayoutIds={targetLayoutIds}
        onToggleTarget={onToggleTarget}
        onConfirm={onConfirm}
      />
    </>
  );
}
