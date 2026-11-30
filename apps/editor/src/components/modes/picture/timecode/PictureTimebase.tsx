import { useRef } from "react";
import { Badge, Button, Select } from "@viritura/ui";
import { FRAME_RATES, useVideoSyncActions, type FrameRateSpec, type VideoSyncState } from "@viritura/video-sync";
import { restoreFocus } from "./timecodeFocus";
import { sourceLabelFor } from "./timingSource";
import styles from "../TimecodePanel.module.css";

const FRAME_RATE_OPTIONS = FRAME_RATES.map((rate) => ({
  value: rate.id,
  label: rate.label,
}));

export function PictureTimebase({
  state,
  selectedRate,
  editing,
  onEditingChange,
}: {
  readonly state: VideoSyncState;
  readonly selectedRate: FrameRateSpec;
  readonly editing: boolean;
  readonly onEditingChange: (editing: boolean) => void;
}) {
  const actions = useVideoSyncActions();
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const metadata = state.mediaMetadata;
  const detected = metadata?.frameRate;
  const selectedMatches = detected ? matchesDetectedRate(selectedRate, state) : false;
  const numberingUnknown =
    !!detected && detected.suggestedFrameRateId === null && isNtscRate(detected.numerator, detected.denominator);
  const confirmedDetected =
    !!detected &&
    selectedMatches &&
    !numberingUnknown &&
    detected.confidence === "high" &&
    detected.mode === "constant";
  const sourceLabel = sourceLabelFor(state.frameRateSource, confirmedDetected);
  const close = () => {
    onEditingChange(false);
    restoreFocus(triggerRef);
  };

  return (
    <div className={styles.settingGroup}>
      <div className={styles.settingHeader}>
        <span className={styles.settingLabel}>Picture timebase</span>
        <Button
          ref={triggerRef}
          variant="link"
          size="sm"
          label={editing ? "Done" : "Change"}
          onClick={() => (editing ? close() : onEditingChange(true))}
        />
      </div>

      {editing ? (
        <Select
          value={selectedRate.id}
          options={FRAME_RATE_OPTIONS}
          onValueChange={(id) => {
            actions.setFrameRate(id);
            close();
          }}
          aria-label="Picture timebase"
        />
      ) : (
        <div className={styles.settingValueRow}>
          <span className={styles.settingValue}>{timebaseLabel(selectedRate)}</span>
          <Badge variant={sourceLabel === "Detected" ? "success" : "muted"}>{sourceLabel}</Badge>
        </div>
      )}

      <TimebaseEvidence
        state={state}
        selectedRate={selectedRate}
        selectedMatches={selectedMatches}
        numberingUnknown={numberingUnknown}
      />
    </div>
  );
}

function TimebaseEvidence({
  state,
  selectedRate,
  selectedMatches,
  numberingUnknown,
}: {
  readonly state: VideoSyncState;
  readonly selectedRate: FrameRateSpec;
  readonly selectedMatches: boolean;
  readonly numberingUnknown: boolean;
}) {
  const actions = useVideoSyncActions();
  const metadata = state.mediaMetadata;
  const detected = metadata?.frameRate;

  if (state.mediaMetadataStatus === "loading") {
    return <p className={styles.metadata}>Reading file metadata…</p>;
  }
  if (state.mediaMetadataStatus === "error") {
    return (
      <p className={styles.metadataWarning}>
        Metadata could not be read. Confirm the timebase from the delivery specification.
      </p>
    );
  }
  if (!detected) {
    return state.attachment === "empty" ? null : (
      <p className={styles.metadata}>No usable frame rate was found in the file.</p>
    );
  }
  if (detected.mode === "variable") {
    const range =
      detected.minimumFps !== null && detected.maximumFps !== null
        ? ` ${detected.minimumFps.toFixed(3)}–${detected.maximumFps.toFixed(3)} fps.`
        : "";
    return (
      <p className={styles.metadataWarning}>
        Variable frame rate detected.{range} Frame-accurate spotting requires a constant-rate reference.
      </p>
    );
  }
  const cadenceWarning =
    detected.mode === "unknown" ? (
      <p className={styles.metadataWarning}>
        File metadata does not confirm whether the cadence is constant. Confirm the delivery before frame-accurate
        spotting.
      </p>
    ) : null;

  const container = metadata.container ?? "File metadata";
  const exact = `${detected.numerator}/${detected.denominator}`;
  const suggestedId = detected.suggestedFrameRateId;

  if (numberingUnknown) {
    const nonDropId = detected.numerator === 60000 ? "59.94" : "29.97";
    const dropId = detected.numerator === 60000 ? "59.94df" : "29.97df";
    return (
      <>
        {cadenceWarning}
        <p className={styles.metadataWarning}>
          {container} reports {detected.fps.toFixed(3)} fps ({exact}) but does not declare DF/NDF.
        </p>
        <div className={styles.numberingChoice}>
          <Button
            variant="default"
            size="sm"
            active={selectedRate.id === nonDropId}
            label="Non-drop"
            onClick={() => actions.setFrameRate(nonDropId)}
          />
          <Button
            variant="default"
            size="sm"
            active={selectedRate.id === dropId}
            label="Drop-frame"
            onClick={() => actions.setFrameRate(dropId)}
          />
        </div>
      </>
    );
  }

  if (!selectedMatches) {
    return (
      <>
        {cadenceWarning}
        <div className={styles.mismatch}>
          <p className={styles.metadataWarning}>
            File reports {detected.fps.toFixed(3)} fps ({exact}).
          </p>
          {suggestedId && detected.mode === "constant" && (
            <Button variant="link" size="sm" label="Use detected" onClick={() => actions.setFrameRate(suggestedId)} />
          )}
        </div>
      </>
    );
  }

  if (cadenceWarning) return cadenceWarning;

  return (
    <p className={styles.metadata}>
      {container} · Constant frame rate · {exact}
    </p>
  );
}

function matchesDetectedRate(selectedRate: FrameRateSpec, state: VideoSyncState): boolean {
  const detected = state.mediaMetadata?.frameRate;
  if (!detected) return false;
  return (
    selectedRate.numerator === detected.numerator &&
    selectedRate.denominator === detected.denominator &&
    (state.mediaMetadata?.timecode.dropFrame === null ||
      selectedRate.dropFrame === state.mediaMetadata?.timecode.dropFrame)
  );
}

function isNtscRate(numerator: number, denominator: number): boolean {
  return denominator === 1001 && (numerator === 30000 || numerator === 60000);
}

function timebaseLabel(rate: FrameRateSpec): string {
  const fps =
    rate.denominator === 1001
      ? (rate.numerator / rate.denominator).toFixed(3)
      : String(rate.numerator / rate.denominator);
  if (rate.numerator === 30000 || rate.numerator === 60000) {
    return `${fps} fps · ${rate.dropFrame ? "Drop-frame" : "Non-drop"}`;
  }
  return `${fps} fps`;
}
