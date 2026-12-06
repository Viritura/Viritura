import { useCallback, useEffect, useMemo, useState } from "react";
import type { Pitch } from "@viritura/core";
import {
  Button,
  Checkbox,
  Dialog,
  DialogActions,
  DialogBody,
  DialogCancelButton,
  DialogHeader,
  DialogPrimaryButton,
  Select,
} from "@viritura/ui";
import { Plus } from "lucide-react";
import {
  STRING_TUNING_PRESETS,
  defaultStringTuningPreset,
  getStringTuningPreset,
  matchStringTuningPreset,
  stepTuningPitch,
  type StringTuningEdit,
} from "../../score/tablature";
import { StringBoard } from "./StringBoard";
import type { StringTuningTarget } from "./types";
import styles from "./StringTuningDialog.module.css";

export interface StringTuningDialogProps {
  readonly open: boolean;
  readonly onClose: () => void;
  readonly target: StringTuningTarget | null;
  readonly onApply: (edit: StringTuningEdit) => void;
  /** Audition an open string (sounding MIDI pitch). */
  readonly onPreview?: (midi: number) => void;
  readonly container?: HTMLElement | null;
}

const MAX_STRINGS = 10;
const PRESET_OPTIONS = [
  { value: "", label: "Custom" },
  ...STRING_TUNING_PRESETS.map((p) => ({ value: p.id, label: p.name })),
];

export function StringTuningDialog({ open, onClose, target, onApply, onPreview, container }: StringTuningDialogProps) {
  const [strings, setStrings] = useState<Pitch[]>([]);
  const [assignStrings, setAssignStrings] = useState(true);

  useEffect(() => {
    if (!open || !target) return;
    const initial = target.strings ?? defaultStringTuningPreset(target.instrumentId).strings;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- controlled-sync: the opened part seeds the local editable tuning
    setStrings(initial.map((p) => ({ ...p })));
    setAssignStrings(true);
  }, [open, target]);

  const presetId = useMemo(() => matchStringTuningPreset(strings), [strings]);

  const handlePreset = useCallback((id: string) => {
    const preset = getStringTuningPreset(id);
    if (preset) setStrings(preset.strings.map((p) => ({ ...p })));
  }, []);

  const retune = useCallback((index: number, semitones: number) => {
    setStrings((prev) => prev.map((p, i) => (i === index ? stepTuningPitch(p, semitones) : p)));
  }, []);

  const remove = useCallback((index: number) => {
    setStrings((prev) => prev.filter((_, i) => i !== index));
  }, []);

  // New strings follow the common fourth interval between adjacent courses.
  const addHigher = useCallback(() => {
    setStrings((prev) => (prev[0] ? [stepTuningPitch(prev[0], 5), ...prev] : prev));
  }, []);
  const addLower = useCallback(() => {
    setStrings((prev) => {
      const lowest = prev[prev.length - 1];
      return lowest ? [...prev, stepTuningPitch(lowest, -5)] : prev;
    });
  }, []);

  const apply = useCallback(
    (edit: StringTuningEdit) => {
      onApply(edit);
      onClose();
    },
    [onApply, onClose],
  );

  const full = strings.length >= MAX_STRINGS;

  return (
    <Dialog open={open} onClose={onClose} size="wide" container={container}>
      <DialogHeader title="String Tuning" subtitle={target?.partName} onClose={onClose} />
      <DialogBody>
        {!target ? (
          <p className={styles.empty}>Select a fretted instrument to set up its strings.</p>
        ) : (
          <div className={styles.root}>
            <div className={styles.presetBar}>
              <span className={styles.presetLabel}>Tuning</span>
              <Select
                className={styles.presetSelect}
                aria-label="Tuning preset"
                fullWidth={false}
                value={presetId}
                onValueChange={handlePreset}
                options={PRESET_OPTIONS}
              />
            </div>
            <Button variant="ghost" size="sm" onClick={addHigher} disabled={full}>
              <Plus size={14} />
              Add higher string
            </Button>
            <StringBoard strings={strings} onRetune={retune} onRemove={remove} onPreview={onPreview} />
            <Button variant="ghost" size="sm" onClick={addLower} disabled={full}>
              <Plus size={14} />
              Add lower string
            </Button>
            <Checkbox
              checked={assignStrings}
              onChange={(e) => setAssignStrings(e.currentTarget.checked)}
              label="Place notes without tablature on strings automatically"
            />
            <p className={styles.hint}>
              Pitches are sounding pitches. Choose Notation, TAB or both for each score from the staff menu in the
              Project panel.
            </p>
          </div>
        )}
      </DialogBody>
      <DialogActions>
        {target?.strings && (
          <Button variant="ghost" onClick={() => apply({ strings: null, assignStrings: false })}>
            Remove tuning
          </Button>
        )}
        <DialogCancelButton />
        <DialogPrimaryButton onClick={() => apply({ strings, assignStrings })} disabled={!target}>
          Apply
        </DialogPrimaryButton>
      </DialogActions>
    </Dialog>
  );
}
