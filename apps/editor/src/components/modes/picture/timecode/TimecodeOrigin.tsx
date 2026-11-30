import { useCallback, useRef, useState } from "react";
import { CornerDownLeft, X } from "lucide-react";
import { Badge, Button, FormInput } from "@viritura/ui";
import { formatTimecode, parseFrameTimecode, type FrameRateSpec, type VideoSyncState } from "@viritura/video-sync";
import {
  ORIGIN_FIELDS,
  originFieldsFromFrame,
  originPreset,
  originSecondsFromFields,
  sanitizeOriginField,
  stepOriginField,
  type OriginField,
  type OriginFieldValues,
} from "../timecodeOrigin";
import { restoreFocus } from "./timecodeFocus";
import { sourceLabelFor } from "./timingSource";
import styles from "../TimecodePanel.module.css";

export function TimecodeOrigin({
  state,
  rate,
  startFrames,
  onChange,
  editing,
  onEditingChange,
}: {
  readonly state: VideoSyncState;
  readonly rate: FrameRateSpec;
  readonly startFrames: number;
  readonly onChange: (seconds: number) => void;
  readonly editing: boolean;
  readonly onEditingChange: (editing: boolean) => void;
}) {
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const display = formatTimecode(0, rate, startFrames);
  const detectedFirstFrame = state.mediaMetadata?.timecode.firstFrame;
  const detectedFrame = detectedFirstFrame ? parseFrameTimecode(detectedFirstFrame, rate) : null;
  const isDetected =
    detectedFrame !== null &&
    detectedFrame === startFrames &&
    (state.mediaMetadata?.timecode.dropFrame === null || state.mediaMetadata?.timecode.dropFrame === rate.dropFrame);
  const sourceLabel = sourceLabelFor(state.timecodeOriginSource, isDetected);
  const close = () => {
    onEditingChange(false);
    restoreFocus(triggerRef);
  };

  return (
    <div className={styles.settingGroup}>
      <div className={styles.settingHeader}>
        <span className={styles.settingLabel}>Timecode origin</span>
        <Button
          ref={triggerRef}
          variant="link"
          size="sm"
          label={editing ? "Cancel" : "Change"}
          onClick={() => (editing ? close() : onEditingChange(true))}
        />
      </div>
      {editing ? (
        <SegmentedOriginEditor
          key={`${rate.id}:${startFrames}`}
          initialFrame={startFrames}
          rate={rate}
          onCommit={(seconds) => {
            onChange(seconds);
            close();
          }}
          onCancel={close}
        />
      ) : (
        <div className={styles.settingValueRow}>
          <span className={styles.originValue}>{display}</span>
          <Badge variant={sourceLabel === "Detected" ? "success" : "muted"}>{sourceLabel}</Badge>
        </div>
      )}
      {!isDetected && detectedFirstFrame && <p className={styles.metadata}>File reports {detectedFirstFrame}.</p>}
    </div>
  );
}

interface SegmentedOriginEditorProps {
  readonly initialFrame: number;
  readonly rate: FrameRateSpec;
  readonly onCommit: (seconds: number) => void;
  readonly onCancel: () => void;
}

function SegmentedOriginEditor({ initialFrame, rate, onCommit, onCancel }: SegmentedOriginEditorProps) {
  const [fields, setFields] = useState<OriginFieldValues>(() => originFieldsFromFrame(initialFrame, rate));
  const [invalid, setInvalid] = useState(false);
  const refs = useRef<Record<OriginField, HTMLInputElement | null>>({
    hours: null,
    minutes: null,
    seconds: null,
    frames: null,
  });

  const submit = useCallback(() => {
    const seconds = originSecondsFromFields(fields, rate);
    if (seconds === null) {
      setInvalid(true);
      return;
    }
    onCommit(seconds);
  }, [fields, rate, onCommit]);

  const update = (field: OriginField, value: string) => {
    const sanitized = sanitizeOriginField(value);
    setFields((current) => ({ ...current, [field]: sanitized }));
    setInvalid(false);
    if (sanitized.length === 2) {
      const next = ORIGIN_FIELDS[ORIGIN_FIELDS.indexOf(field) + 1];
      if (next) {
        setTimeout(() => {
          refs.current[next]?.focus();
          refs.current[next]?.select();
        }, 0);
      }
    }
  };

  const segment = (field: OriginField, label: string, autoFocus = false) => (
    <FormInput
      ref={(element) => {
        refs.current[field] = element;
      }}
      autoFocus={autoFocus}
      className={styles.originSegment}
      value={fields[field]}
      inputMode="numeric"
      pattern="[0-9]*"
      maxLength={2}
      aria-label={label}
      aria-invalid={invalid}
      onFocus={(event) => event.currentTarget.select()}
      onChange={(event) => update(field, event.currentTarget.value)}
      onKeyDown={(event) => {
        if (event.key === "Enter") submit();
        if (event.key === "Escape") onCancel();
        if (event.key === "ArrowUp" || event.key === "ArrowDown") {
          event.preventDefault();
          setFields((current) => stepOriginField(current, field, event.key === "ArrowUp" ? 1 : -1, rate));
          setInvalid(false);
        }
      }}
    />
  );

  return (
    <div className={styles.originEditor}>
      <div className={styles.segmentedTimecode} role="group" aria-label="Timecode origin">
        {segment("hours", "Origin hours", true)}
        <span aria-hidden="true">:</span>
        {segment("minutes", "Origin minutes")}
        <span aria-hidden="true">:</span>
        {segment("seconds", "Origin seconds")}
        <span aria-hidden="true">{rate.dropFrame ? ";" : ":"}</span>
        {segment("frames", "Origin frames")}
        <Button variant="ghost" size="sm" shape="icon" tooltip="Set timecode origin" onClick={submit}>
          <CornerDownLeft size={13} />
        </Button>
        <Button variant="ghost" size="sm" shape="icon" tooltip="Cancel" onClick={onCancel}>
          <X size={13} />
        </Button>
      </div>
      <div className={styles.originPresets}>
        <span className={styles.presetLabel}>Common starts</span>
        {[0, 1, 10].map((hours) => (
          <Button
            key={hours}
            variant="ghost"
            size="sm"
            label={`${String(hours).padStart(2, "0")}:00`}
            onClick={() => {
              setFields(originPreset(hours));
              setInvalid(false);
            }}
          />
        ))}
      </div>
      {invalid && (
        <p className={styles.metadataWarning} role="alert">
          Enter a valid SMPTE label for this timebase.
        </p>
      )}
    </div>
  );
}
