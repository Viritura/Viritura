import { useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import type { HarpPedalTuning } from "@viritura/core";
import { TextPopover } from "@viritura/ui";
import { HarpPedalControls } from "./HarpPedalControls";
import {
  formatHarpPedalAlter,
  formatHarpPedalText,
  HARP_PEDAL_ORDER,
  harpPedalTextError,
  moveHarpPedal,
  NATURAL_PEDALS,
  parseHarpPedalText,
} from "./harpPedalText";
import styles from "./HarpPedalControls.module.css";

export interface HarpPedalEntryPopoverProps {
  readonly open: boolean;
  readonly onClose: () => void;
  readonly position: { x: number; y: number };
  /** Pedal setting shown when the popover opens; defaults to all naturals. */
  readonly initialTuning?: HarpPedalTuning;
  /** Return exactly `false` to keep the popover open. */
  readonly onSubmit: (tuning: HarpPedalTuning) => boolean;
  /** Full validation; defaults to {@link harpPedalTextError}. */
  readonly validate?: (value: string) => string | null;
  /** Extra actions below the pedal controls. */
  readonly children?: ReactNode;
}

/** Harp pedal diagram entry: a text field (`^` flat, `-` natural, `v` sharp) plus per-pedal controls. */
export function HarpPedalEntryPopover({
  open,
  onClose,
  position,
  initialTuning,
  onSubmit,
  validate = harpPedalTextError,
  children,
}: HarpPedalEntryPopoverProps) {
  const [text, setText] = useState(() => formatHarpPedalText(initialTuning ?? NATURAL_PEDALS));
  const pendingCaret = useRef<{ input: HTMLInputElement; position: number } | null>(null);

  useLayoutEffect(() => {
    const caret = pendingCaret.current;
    if (!caret) return;
    caret.input.setSelectionRange(caret.position, caret.position);
    pendingCaret.current = null;
  }, [text]);

  function updateTextAtCaret(input: HTMLInputElement, next: string, position: number): void {
    if (next !== text) {
      pendingCaret.current = { input, position };
      setText(next);
    } else {
      input.setSelectionRange(position, position);
    }
  }

  function handleInputKeyDown(event: KeyboardEvent<HTMLInputElement>): void {
    if (event.ctrlKey || event.metaKey || event.altKey || event.nativeEvent.isComposing) return;
    const input = event.currentTarget;
    const start = input.selectionStart ?? 0;
    if ((event.key === "ArrowUp" || event.key === "ArrowDown") && !event.shiftKey) {
      const tuning = parseHarpPedalText(text);
      if (!tuning) return;
      event.preventDefault();
      const positions = Array.from(text.matchAll(/[\^vV-]/g), (match) => match.index);
      const nextPedal = positions.findIndex((position) => position >= start);
      const pedalIndex = nextPedal === -1 ? positions.length - 1 : nextPedal;
      const index = positions[pedalIndex]!;
      const letter = HARP_PEDAL_ORDER[pedalIndex]!;
      const current = tuning[letter];
      const next = moveHarpPedal(current, event.key === "ArrowUp" ? "up" : "down");
      const value = next === current ? text : text.slice(0, index) + formatHarpPedalAlter(next) + text.slice(index + 1);
      updateTextAtCaret(input, value, index);
      return;
    }
    if (!/^[\^vV-]$/.test(event.key) || !/^[\^vV-]{3}\|[\^vV-]{4}$/.test(text)) return;
    event.preventDefault();
    const index = start === 3 ? 4 : start;
    if (index >= text.length) return;
    const next = text.slice(0, index) + event.key.toLowerCase() + text.slice(index + 1);
    updateTextAtCaret(input, next, index === 2 ? 4 : index + 1);
  }

  return (
    <TextPopover
      open={open}
      onClose={onClose}
      onSubmit={(value) => {
        const tuning = parseHarpPedalText(value);
        return tuning ? onSubmit(tuning) : false;
      }}
      position={position}
      className={styles.popover}
      title="Harp pedals"
      placeholder="^--|--v^"
      value={text}
      onValueChange={setText}
      onInputKeyDown={handleInputKeyDown}
      validate={validate}
      submitLabel="Apply"
      renderPreview={(value) => {
        const error = validate(value);
        return error ? <span role="status">{error}</span> : null;
      }}
    >
      <HarpPedalControls
        tuning={parseHarpPedalText(text)}
        onChange={(tuning) => setText(formatHarpPedalText(tuning))}
      />
      {children}
    </TextPopover>
  );
}
