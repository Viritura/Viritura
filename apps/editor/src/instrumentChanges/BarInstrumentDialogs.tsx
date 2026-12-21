import { useState, type ReactNode } from "react";
import { useStore } from "zustand";
import { toast } from "sonner";
import type { Score } from "@viritura/core";
import { Dialog, DialogActions, DialogBody, DialogCancelButton, DialogHeader } from "@viritura/ui";
import type { DocumentStore } from "../store/documentStore";
import type { SelectionState } from "../store/selectionStore";
import { closeDialog, useDialogStore } from "../store/dialogStore";
import { InstrumentCatalogPicker } from "../components/parts/InstrumentCatalogPicker";
import { catalogPickerName, getCatalogInstrument } from "../score/InstrumentCatalog";
import { TuningChangeFields } from "./TuningChangeFields";
import {
  activeBarPartIndex,
  instrumentChangeCompatibility,
  resolveBarInstrumentTarget,
  switchToInstrument,
  switchToTuning,
  type BarChangeResult,
  type BarInstrumentTarget,
} from "./barChanges";
import styles from "./BarInstrumentDialogs.module.css";

type Kind = "instrument" | "tuning";

interface HostProps {
  kind: Kind;
  open: boolean;
  onClose: () => void;
  store: DocumentStore;
  selection: SelectionState;
  updateScore: (score: Score) => void;
}

const TITLES: Record<Kind, string> = { instrument: "Add instrument", tuning: "Add tuning" };

/** The dialogs behind the instrument-change submenu's "Add instrument" and "Add tuning". */
export function BarInstrumentDialogs(props: Pick<HostProps, "store" | "selection" | "updateScore">) {
  const instrumentOpen = useDialogStore((state) => state.open.barInstrumentAdd);
  const tuningOpen = useDialogStore((state) => state.open.barTuningAdd);
  return (
    <>
      <BarInstrumentDialogHost
        {...props}
        kind="instrument"
        open={instrumentOpen}
        onClose={() => closeDialog("barInstrumentAdd")}
      />
      <BarInstrumentDialogHost {...props} kind="tuning" open={tuningOpen} onClose={() => closeDialog("barTuningAdd")} />
    </>
  );
}

export function BarInstrumentDialogHost(props: HostProps) {
  const score = useStore(props.store, (state) => state.workingScore ?? state.score);
  if (!props.open) return null;
  const target = resolveBarInstrumentTarget(score, props.selection);
  if (!score || !target) {
    return (
      <Dialog open size="wide" onClose={props.onClose}>
        <DialogHeader title={TITLES[props.kind]} onClose={props.onClose} />
        <DialogBody>Select a single bar in one source part to change its instrument.</DialogBody>
        <DialogActions>
          <DialogCancelButton />
        </DialogActions>
      </Dialog>
    );
  }
  const part = score.parts[target.partIndex]!;
  return <AddForm key={`${part.id ?? target.partIndex}:${target.measureIndex}`} {...props} target={target} />;
}

interface FormProps extends HostProps {
  target: BarInstrumentTarget;
}

function AddForm({ kind, onClose, store, updateScore, target }: FormProps) {
  const score = useStore(store, (state) => state.workingScore ?? state.score)!;
  const [error, setError] = useState<string>();
  const active = score.parts[activeBarPartIndex(score, target)]!;
  const instrumentId = active._x?.viritura?.instrumentId ?? "";
  const catalog = getCatalogInstrument(instrumentId);

  function run(change: (latest: Score) => BarChangeResult): void {
    const document = store.getState();
    const latest = document.workingScore ?? document.score;
    if (!latest?.parts[target.partIndex]) {
      setError("The selected part no longer exists.");
      return;
    }
    const result = change(latest);
    if (result.error) {
      setError(result.error);
      toast.error(result.error);
      return;
    }
    updateScore(result.score);
    onClose();
  }

  let body: ReactNode;
  if (kind === "instrument") {
    body = (
      <>
        <p>The new instrument joins this player and takes over from the start of this bar.</p>
        <InstrumentCatalogPicker
          autoFocus
          onSelect={(instrument) => run((latest) => switchToInstrument(latest, target, instrument))}
          onBlockedSelect={(_instrument, analysis) => setError(analysis.message)}
          compatibility={(instrument) => {
            const message = instrumentChangeCompatibility(active, instrument);
            return {
              status: message ? "blocked" : "compatible",
              message: message ?? "Add this instrument to the player and switch to it here.",
            };
          }}
        />
      </>
    );
  } else {
    body = (
      <TuningChangeFields
        instrumentId={instrumentId}
        instrumentName={catalog ? catalogPickerName(catalog) : active.name}
        transposition={active.transposition}
        onSwitch={(transposition) => run((latest) => switchToTuning(latest, target, transposition))}
      />
    );
  }

  return (
    <Dialog open size="wide" onClose={onClose}>
      <DialogHeader title={TITLES[kind]} onClose={onClose} />
      <DialogBody>
        <p className={styles.scope}>
          <strong>
            {active.name}, bar {target.measureIndex + 1}
          </strong>
        </p>
        {body}
        {error && <p role="alert">{error}</p>}
      </DialogBody>
      <DialogActions>
        <DialogCancelButton />
      </DialogActions>
    </Dialog>
  );
}
