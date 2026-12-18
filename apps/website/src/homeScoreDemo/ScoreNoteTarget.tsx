import { useState, type KeyboardEvent, type MouseEvent } from "react";
import type { DisplayList, Engine, MeasureGeometry } from "@viritura/score-engine";
import {
  MIDDLE_LINE_PITCH,
  STAFF_LABELS,
  STEPS_PER_BEAT,
  clampPitch,
  pitchLabel,
  snapStep,
  type DemoDuration,
  type DemoNote,
  type DemoStaff,
} from "./condensingScore";

interface ScoreNoteTargetProps {
  readonly engine: Engine;
  readonly displayList: DisplayList;
  readonly bounds: MeasureGeometry;
  readonly staff: DemoStaff;
  readonly width: number;
  readonly height: number;
  readonly duration: DemoDuration;
  readonly onWrite: (staff: DemoStaff, note: DemoNote) => void;
  readonly onMove: (message: string) => void;
}

export function ScoreNoteTarget({
  engine,
  displayList,
  bounds,
  staff,
  width,
  height,
  duration,
  onWrite,
  onMove,
}: ScoreNoteTargetProps) {
  const [cursor, setCursor] = useState({ step: 0, pitch: MIDDLE_LINE_PITCH });
  const cursorStep = snapStep(cursor.step, duration);
  const staffSpace = bounds.height / 4;
  const targetTop = bounds.y - staffSpace;
  const targetHeight = bounds.height + 2 * staffSpace;
  const contentWidth = bounds.x + bounds.width - bounds.contentX;
  const cursorX = engine.positionToCanvas(displayList, {
    measureIndex: bounds.index,
    beat: cursorStep / STEPS_PER_BEAT,
    partId: bounds.partId,
  })?.x;
  const cursorY = bounds.y + bounds.height / 2 - (cursor.pitch - MIDDLE_LINE_PITCH) * (staffSpace / 2);

  function write(event: MouseEvent<HTMLButtonElement>): void {
    let { step, pitch } = cursor;
    if (event.detail !== 0) {
      const rect = event.currentTarget.getBoundingClientRect();
      const relativeX = Math.min(0.99999, (event.clientX - rect.left) / rect.width);
      const x = bounds.contentX + relativeX * contentWidth;
      const y = targetTop + ((event.clientY - rect.top) / rect.height) * targetHeight;
      const hit = engine.canvasToBeat(displayList, bounds.page, x, bounds.y + bounds.height / 2);
      if (!hit) {
        onMove("Click inside the measure to enter a note.");
        return;
      }
      step = (hit.beat - bounds.index * bounds.totalBeats) * STEPS_PER_BEAT;
      pitch = clampPitch(MIDDLE_LINE_PITCH + Math.round((bounds.y + bounds.height / 2 - y) / (staffSpace / 2)));
    }
    const note = { measure: bounds.index, step: snapStep(step, duration), pitch, duration };
    setCursor({ step: note.step, pitch });
    onWrite(staff, note);
  }

  function moveCursor(event: KeyboardEvent<HTMLButtonElement>): void {
    let { pitch } = cursor;
    let step = cursorStep;
    switch (event.key) {
      case "ArrowLeft":
        step -= duration.steps;
        break;
      case "ArrowRight":
        step += duration.steps;
        break;
      case "ArrowUp":
        pitch++;
        break;
      case "ArrowDown":
        pitch--;
        break;
      default:
        return;
    }
    event.preventDefault();
    const next = { step: snapStep(step, duration), pitch: clampPitch(pitch) };
    setCursor(next);
    onMove(
      `${STAFF_LABELS[staff]}, bar ${bounds.index + 1}, beat ${1 + next.step / STEPS_PER_BEAT}: ${pitchLabel(next.pitch)}.`,
    );
  }

  return (
    <button
      type="button"
      className="score-demo-note-target"
      aria-label={`${STAFF_LABELS[staff]}, bar ${bounds.index + 1}`}
      aria-describedby="score-demo-keyboard"
      style={{
        left: `${(bounds.contentX / width) * 100}%`,
        top: `${(targetTop / height) * 100}%`,
        width: `${(contentWidth / width) * 100}%`,
        height: `${(targetHeight / height) * 100}%`,
      }}
      onClick={write}
      onKeyDown={moveCursor}
    >
      {cursorX !== undefined && (
        <span
          className="score-demo-note-cursor"
          aria-hidden="true"
          style={{
            left: `${((cursorX - bounds.contentX) / contentWidth) * 100}%`,
            top: `${((cursorY - targetTop) / targetHeight) * 100}%`,
          }}
        />
      )}
    </button>
  );
}
