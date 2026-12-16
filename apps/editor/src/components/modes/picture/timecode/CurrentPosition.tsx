import { useCallback, useRef, useState } from "react";
import { ChevronFirst, ChevronLast, CornerDownLeft, X } from "lucide-react";
import { Button, Dialog, DialogBody, DialogTitle, FormInput } from "@viritura/ui";
import { formatTimecode, parseTimecodeSeconds, type FrameRateSpec } from "@viritura/video-sync";
import { restoreFocus } from "./timecodeFocus";
import styles from "../TimecodePanel.module.css";

interface CurrentPositionProps {
  readonly pictureSeconds: number;
  readonly rate: FrameRateSpec;
  readonly startFrames: number;
  readonly onJump: (seconds: number) => void;
  readonly onStep: (frames: number) => void;
  readonly editing: boolean;
  readonly vertical: boolean;
  readonly onEditingChange: (editing: boolean) => void;
}

export function CurrentPosition({
  pictureSeconds,
  rate,
  startFrames,
  onJump,
  onStep,
  editing,
  vertical,
  onEditingChange,
}: CurrentPositionProps) {
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const display = formatTimecode(pictureSeconds, rate, startFrames);
  const close = () => {
    onEditingChange(false);
    restoreFocus(triggerRef);
  };
  const editor = editing && (
    <InlineTimecodeEditor
      key={`${rate.id}:${startFrames}`}
      initialValue={display}
      rate={rate}
      actionLabel="Jump to timecode"
      onCommit={(seconds) => {
        onJump(seconds);
        close();
      }}
      onCancel={close}
    />
  );

  return (
    <div className={styles.readout}>
      {editing && !vertical ? (
        editor
      ) : (
        <Button
          ref={triggerRef}
          variant="ghost"
          size="sm"
          className={styles.timecodeButton}
          tooltip="Go to timecode"
          onClick={() => onEditingChange(true)}
        >
          {display}
        </Button>
      )}
      {vertical && editing && (
        <Dialog open={editing} onClose={close}>
          <DialogTitle>Jump to timecode</DialogTitle>
          <DialogBody>{editor}</DialogBody>
        </Dialog>
      )}
      <div className={styles.stepper}>
        <Button variant="ghost" size="sm" shape="icon" tooltip="Back one frame" onClick={() => onStep(-1)}>
          <ChevronFirst size={14} />
        </Button>
        <Button variant="ghost" size="sm" shape="icon" tooltip="Forward one frame" onClick={() => onStep(1)}>
          <ChevronLast size={14} />
        </Button>
      </div>
    </div>
  );
}

interface InlineTimecodeEditorProps {
  readonly initialValue: string;
  readonly rate: FrameRateSpec;
  readonly actionLabel: string;
  readonly onCommit: (seconds: number) => void;
  readonly onCancel: () => void;
}

function InlineTimecodeEditor({ initialValue, rate, actionLabel, onCommit, onCancel }: InlineTimecodeEditorProps) {
  const [text, setText] = useState(initialValue);
  const [invalid, setInvalid] = useState(false);

  const submit = useCallback(() => {
    const seconds = parseTimecodeSeconds(text, rate);
    if (seconds === null) {
      setInvalid(true);
      return;
    }
    onCommit(seconds);
  }, [text, rate, onCommit]);

  return (
    <div className={styles.inlineEditor}>
      <FormInput
        autoFocus
        value={text}
        aria-label={actionLabel}
        aria-invalid={invalid}
        onChange={(event) => {
          setText(event.currentTarget.value);
          setInvalid(false);
        }}
        onKeyDown={(event) => {
          if (event.key === "Enter") submit();
          if (event.key === "Escape") onCancel();
        }}
      />
      <Button variant="ghost" size="sm" shape="icon" tooltip={actionLabel} onClick={submit}>
        <CornerDownLeft size={13} />
      </Button>
      <Button variant="ghost" size="sm" shape="icon" tooltip="Cancel" onClick={onCancel}>
        <X size={13} />
      </Button>
    </div>
  );
}
