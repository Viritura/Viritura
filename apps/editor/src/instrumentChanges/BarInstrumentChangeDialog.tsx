import { useState } from "react";
import { useStore } from "zustand";
import { toast } from "sonner";
import type { Score } from "@viritura/core";
import {
  Button,
  Collapsible,
  Dialog,
  DialogActions,
  DialogBody,
  DialogCancelButton,
  DialogHeader,
  DialogPrimaryButton,
} from "@viritura/ui";
import type { DocumentStore } from "../store/documentStore";
import type { SelectionState } from "../store/selectionStore";
import { closeDialog, useDialogStore } from "../store/dialogStore";
import { InstrumentCatalogPicker } from "../components/parts/InstrumentCatalogPicker";
import { catalogPickerName, getCatalogInstrument } from "../score/InstrumentCatalog";
import { ChangeLabelFields } from "./ChangeLabelFields";
import { PerformerInstrumentList } from "./PerformerInstrumentList";
import { TuningChangeFields } from "./TuningChangeFields";
import {
  activeBarPartIndex,
  hasBarChange,
  instrumentChangeCompatibility,
  performerChoices,
  removeBarInstrumentChange,
  resolveBarInstrumentTarget,
  switchToInstrument,
  switchToPart,
  switchToTuning,
  type BarChangeResult,
  type BarInstrumentTarget,
} from "./barChanges";
import { applyChangeLabels, readChangeLabels, type ChangeLabelState } from "./changeLabels";
import styles from "./BarInstrumentChangeDialog.module.css";

interface HostProps {
  open: boolean;
  onClose: () => void;
  store: DocumentStore;
  selection: SelectionState;
  updateScore: (score: Score) => void;
}

const TITLE = "Change instrument or tuning";

export function BarInstrumentChangeDialogs(props: Pick<HostProps, "store" | "selection" | "updateScore">) {
  const instrumentOpen = useDialogStore((state) => state.open.barInstrumentChange);
  return (
    <BarInstrumentChangeDialogHost
      {...props}
      open={instrumentOpen}
      onClose={() => closeDialog("barInstrumentChange")}
    />
  );
}

export function BarInstrumentChangeDialogHost(props: HostProps) {
  const score = useStore(props.store, (state) => state.workingScore ?? state.score);
  if (!props.open) return null;
  const target = resolveBarInstrumentTarget(score, props.selection);
  if (!score || !target) {
    return (
      <Dialog open size="wide" onClose={props.onClose}>
        <DialogHeader title={TITLE} onClose={props.onClose} />
        <DialogBody>Select a single bar in one source part to change its instrument or tuning.</DialogBody>
        <DialogActions>
          <DialogCancelButton />
        </DialogActions>
      </Dialog>
    );
  }
  const part = score.parts[target.partIndex]!;
  return <BarChangeForm key={`${part.id ?? target.partIndex}:${target.measureIndex}`} {...props} target={target} />;
}

interface FormProps extends HostProps {
  target: BarInstrumentTarget;
}

function BarChangeForm({ onClose, store, updateScore, target }: FormProps) {
  const score = useStore(store, (state) => state.workingScore ?? state.score)!;
  const [view, setView] = useState<"list" | "add">("list");
  const [labels, setLabels] = useState<ChangeLabelState>(() => readChangeLabels(score, target));
  const [labelsEdited, setLabelsEdited] = useState(false);
  const [error, setError] = useState<string>();
  const active = score.parts[activeBarPartIndex(score, target)]!;
  const choices = performerChoices(score, target);
  const activeName = choices.find((choice) => choice.active)?.displayName ?? active.name;
  const instrumentId = active._x?.viritura?.instrumentId ?? "";
  const catalog = getCatalogInstrument(instrumentId);
  const existingChange = hasBarChange(score, target);

  function editLabels(update: Partial<ChangeLabelState>): void {
    setLabels((previous) => ({ ...previous, ...update }));
    setLabelsEdited(true);
  }

  function current(): Score | null {
    const document = store.getState();
    const latest = document.workingScore ?? document.score;
    if (!latest?.parts[target.partIndex]) {
      setError("The selected part no longer exists.");
      return null;
    }
    return latest;
  }

  function finish(result: BarChangeResult, withLabels = labelsEdited): void {
    if (result.error) {
      setError(result.error);
      toast.error(result.error);
      return;
    }
    updateScore(withLabels ? applyChangeLabels(result.score, target, labels) : result.score);
    onClose();
  }

  function run(change: (latest: Score) => BarChangeResult, withLabels?: boolean): void {
    const latest = current();
    if (latest) finish(change(latest), withLabels);
  }

  return (
    <Dialog open size="wide" onClose={onClose}>
      <DialogHeader title={TITLE} onClose={onClose} />
      <DialogBody>
        <p className={styles.scope}>
          <strong>
            {activeName}, bar {target.measureIndex + 1}
          </strong>
        </p>
        {view === "list" ? (
          <>
            <p>
              Choose the instrument this player switches to from the start of this bar. It plays until the next change;
              the music in that range moves to the chosen instrument.
            </p>
            <PerformerInstrumentList
              choices={choices}
              onPick={(partIndex) => run((latest) => switchToPart(latest, target, partIndex))}
              onAddInstrument={() => {
                setError(undefined);
                setView("add");
              }}
            />
            {!active.kit && (
              <Collapsible title="Customize tuning">
                <TuningChangeFields
                  instrumentId={instrumentId}
                  instrumentName={catalog ? catalogPickerName(catalog) : active.name}
                  transposition={active.transposition}
                  onSwitch={(transposition) => run((latest) => switchToTuning(latest, target, transposition))}
                />
              </Collapsible>
            )}
          </>
        ) : (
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
            <Button onClick={() => setView("list")}>Back to this player&apos;s instruments</Button>
          </>
        )}
        <Collapsible title="Change labels">
          <ChangeLabelFields
            {...labels}
            houseStyle={score.instrumentChangeStyle}
            setText={(text) => editLabels({ text })}
            setHidden={(hidden) => editLabels({ hidden })}
            setReminderText={(reminderText) => editLabels({ reminderText })}
            setReminderHidden={(reminderHidden) => editLabels({ reminderHidden })}
          />
        </Collapsible>
        {error && <p role="alert">{error}</p>}
      </DialogBody>
      <DialogActions>
        {existingChange && (
          <Button onClick={() => run((latest) => removeBarInstrumentChange(latest, target), false)}>
            Remove change
          </Button>
        )}
        <DialogCancelButton />
        {existingChange && (
          <DialogPrimaryButton disabled={!labelsEdited} onClick={() => run((latest) => ({ score: latest }), true)}>
            Save labels
          </DialogPrimaryButton>
        )}
      </DialogActions>
    </Dialog>
  );
}
