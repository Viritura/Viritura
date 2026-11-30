import { useState } from "react";
import { Loader2 } from "lucide-react";
import { Button, DialogActions, FolderPickerInput, FormField, FormInput, Select } from "@viritura/ui";
import { getProjectFolderNameError } from "../../app/projectFolder";
import { DEFAULT_NEW_SCORE_SETTINGS, type InitialScoreSettings } from "../../score/ScoreBuilder";
import styles from "../StartCenter.module.css";

const KEY_OPTIONS = [
  { value: "-7", label: "C♭ major" },
  { value: "-6", label: "G♭ major" },
  { value: "-5", label: "D♭ major" },
  { value: "-4", label: "A♭ major" },
  { value: "-3", label: "E♭ major" },
  { value: "-2", label: "B♭ major" },
  { value: "-1", label: "F major" },
  { value: "0", label: "C major" },
  { value: "1", label: "G major" },
  { value: "2", label: "D major" },
  { value: "3", label: "A major" },
  { value: "4", label: "E major" },
  { value: "5", label: "B major" },
  { value: "6", label: "F♯ major" },
  { value: "7", label: "C♯ major" },
];
const TIME_UNIT_OPTIONS = [2, 4, 8, 16].map((unit) => ({ value: String(unit), label: String(unit) }));

export function NewProjectForm({
  onChooseLocation,
  onCreate,
  onCreated,
}: {
  onChooseLocation: () => Promise<FileSystemDirectoryHandle | null>;
  onCreate: (
    projectName: string,
    parentHandle: FileSystemDirectoryHandle,
    initialScore: InitialScoreSettings,
  ) => Promise<boolean>;
  onCreated: () => void;
}) {
  const [projectName, setProjectName] = useState("");
  const [dirty, setDirty] = useState(false);
  const [blurred, setBlurred] = useState(false);
  const [submitAttempted, setSubmitAttempted] = useState(false);
  const [parentHandle, setParentHandle] = useState<FileSystemDirectoryHandle | null>(null);
  const [choosingLocation, setChoosingLocation] = useState(false);
  const [working, setWorking] = useState(false);
  const [timeCount, setTimeCount] = useState(String(DEFAULT_NEW_SCORE_SETTINGS.time.count));
  const [timeUnit, setTimeUnit] = useState(String(DEFAULT_NEW_SCORE_SETTINGS.time.unit));
  const [keyFifths, setKeyFifths] = useState(String(DEFAULT_NEW_SCORE_SETTINGS.keyFifths));
  const [tempoBpm, setTempoBpm] = useState(String(DEFAULT_NEW_SCORE_SETTINGS.tempoBpm));
  const [measureCount, setMeasureCount] = useState(String(DEFAULT_NEW_SCORE_SETTINGS.measureCount));
  const error = getProjectFolderNameError(projectName);
  const initialScore = parseInitialScoreSettings({ timeCount, timeUnit, keyFifths, tempoBpm, measureCount });
  const initialScoreInvalid = initialScore === null;
  const showError = Boolean(error) && (submitAttempted || (dirty && blurred));

  const create = async () => {
    setSubmitAttempted(true);
    if (error || !parentHandle || working || !initialScore) return;
    setWorking(true);
    try {
      if (await onCreate(projectName.trim(), parentHandle, initialScore)) onCreated();
    } finally {
      setWorking(false);
    }
  };

  const chooseLocation = async () => {
    if (choosingLocation) return;
    setChoosingLocation(true);
    try {
      const selected = await onChooseLocation();
      if (selected) setParentHandle(selected);
    } finally {
      setChoosingLocation(false);
    }
  };

  const submit = () => {
    setSubmitAttempted(true);
    if (error) return;
    void (parentHandle ? create() : chooseLocation());
  };

  return (
    <form
      className={styles.projectFormShell}
      onSubmit={(event) => {
        event.preventDefault();
        submit();
      }}
    >
      <div className={styles.projectFormScroll}>
        <section className={styles.projectForm}>
          <p className={styles.projectFormIntro}>
            Create a project folder for your score and version history. Instruments and layouts come next.
          </p>
          <FormField
            label="Project name"
            error={showError ? (error ?? undefined) : undefined}
            className={styles.projectNameField}
          >
            <FormInput
              large
              autoFocus
              required
              value={projectName}
              placeholder="My Project"
              onInvalid={(event) => {
                event.preventDefault();
                setSubmitAttempted(true);
              }}
              onBlur={() => setBlurred(true)}
              onChange={(event) => {
                if (!dirty) setBlurred(false);
                setDirty(true);
                setProjectName(event.target.value);
              }}
            />
          </FormField>
          <FormField
            label="Project location"
            message={
              showError
                ? undefined
                : parentHandle
                  ? `New folder: ${parentHandle.name} / ${projectName.trim() || "Project name"}`
                  : "Choose the folder that should contain your new project."
            }
          >
            <FolderPickerInput
              large
              required
              value={parentHandle?.name}
              placeholder={choosingLocation ? "Choosing folder…" : "Choose a folder…"}
              disabled={working || choosingLocation}
              onClick={() => void chooseLocation()}
            />
          </FormField>
          <section className={styles.initialScoreSection} aria-labelledby="new-project-initial-score">
            <h3 id="new-project-initial-score" className={styles.initialScoreHeading}>
              Initial score
            </h3>
            <div className={styles.initialScoreGrid}>
              <FormField label="Time signature">
                <div className={styles.timeSignatureFields}>
                  <FormInput
                    large
                    type="number"
                    min={1}
                    max={32}
                    value={timeCount}
                    data-testid="new-project-time-count"
                    aria-label="Time signature beats"
                    onChange={(event) => setTimeCount(event.target.value)}
                  />
                  <Select
                    size="lg"
                    value={timeUnit}
                    options={TIME_UNIT_OPTIONS}
                    aria-label="Time signature beat unit"
                    data-testid="new-project-time-unit"
                    onValueChange={setTimeUnit}
                  />
                </div>
              </FormField>
              <FormField label="Key signature">
                <Select
                  size="lg"
                  value={keyFifths}
                  options={KEY_OPTIONS}
                  aria-label="Initial key signature"
                  data-testid="new-project-key"
                  onValueChange={setKeyFifths}
                />
              </FormField>
              <FormField label="Tempo (BPM)">
                <FormInput
                  large
                  type="number"
                  min={20}
                  max={400}
                  value={tempoBpm}
                  data-testid="new-project-tempo"
                  onChange={(event) => setTempoBpm(event.target.value)}
                />
              </FormField>
              <FormField label="Bars">
                <FormInput
                  large
                  type="number"
                  min={1}
                  max={999}
                  value={measureCount}
                  data-testid="new-project-bars"
                  onChange={(event) => setMeasureCount(event.target.value)}
                />
              </FormField>
            </div>
          </section>
        </section>
      </div>
      <DialogActions className={styles.projectDialogActions}>
        <Button
          type="submit"
          variant="primary"
          disabled={Boolean(error) || !parentHandle || working || choosingLocation || initialScoreInvalid}
        >
          {working && <Loader2 className={styles.accountSpin} size={16} />}
          {working ? "Creating project" : "Create project"}
        </Button>
      </DialogActions>
    </form>
  );
}

function parseInitialScoreSettings(values: {
  timeCount: string;
  timeUnit: string;
  keyFifths: string;
  tempoBpm: string;
  measureCount: string;
}): InitialScoreSettings | null {
  const timeCount = Number(values.timeCount);
  const timeUnit = Number(values.timeUnit);
  const keyFifths = Number(values.keyFifths);
  const tempoBpm = Number(values.tempoBpm);
  const measureCount = Number(values.measureCount);
  if (
    !Number.isInteger(timeCount) ||
    timeCount < 1 ||
    timeCount > 32 ||
    ![2, 4, 8, 16].includes(timeUnit) ||
    !Number.isInteger(keyFifths) ||
    keyFifths < -7 ||
    keyFifths > 7 ||
    !Number.isFinite(tempoBpm) ||
    tempoBpm < 20 ||
    tempoBpm > 400 ||
    !Number.isInteger(measureCount) ||
    measureCount < 1 ||
    measureCount > 999
  ) {
    return null;
  }
  return { time: { count: timeCount, unit: timeUnit }, keyFifths, tempoBpm, measureCount };
}
