import { useState, type KeyboardEvent, type MouseEvent } from "react";
import type { MeasureGeometry } from "@viritura/score-engine";
import {
  STAVES,
  STEPS_PER_BEAT,
  STEPS_PER_MEASURE,
  barNumber,
  clampPitch,
  pitchLabel,
  snapStep,
  type DemoDuration,
  type DemoNote,
  type DemoNoteSelection,
  type DemoStaff,
} from "./condensingScore";
import {
  middleLinePitch,
  noteNearPoint,
  noteheadWidth,
  pitchAtY,
  pitchY,
  stepAtX,
  type ScorePoint,
} from "./scoreCoordinates";

interface ScoreNoteTargetProps {
  readonly bounds: MeasureGeometry;
  readonly grid: readonly number[];
  readonly notes: readonly DemoNoteSelection[];
  readonly selection: DemoNoteSelection | null;
  readonly staff: DemoStaff;
  readonly band: { readonly top: number; readonly bottom: number };
  readonly width: number;
  readonly height: number;
  readonly duration: DemoDuration;
  readonly onWrite: (staff: DemoStaff, note: DemoNote) => void;
  readonly onSelect: (selection: DemoNoteSelection | null) => void;
  readonly onDelete: () => void;
  readonly onMove: (message: string) => void;
}

export function ScoreNoteTarget({
  bounds,
  grid,
  notes,
  selection,
  staff,
  band,
  width,
  height,
  duration,
  onWrite,
  onSelect,
  onDelete,
  onMove,
}: ScoreNoteTargetProps) {
  const [cursor, setCursor] = useState(() => ({ step: 0, pitch: middleLinePitch(bounds) }));
  const [pointer, setPointer] = useState<ScorePoint | null>(null);
  const staffSpace = bounds.height / 4;
  const targetTop = Math.max(band.top, bounds.y - 1.5 * staffSpace);
  const lowestNote = Math.max(...notes.map(({ note }) => pitchY(bounds, note.pitch)));
  const targetBottom = Math.min(
    band.bottom,
    Math.max(bounds.y + bounds.height + 1.5 * staffSpace, lowestNote + staffSpace),
  );
  const targetHeight = targetBottom - targetTop;
  const contentWidth = bounds.x + bounds.width - bounds.contentX;
  const hoveredNote = pointer && noteNearPoint(bounds, grid, notes, pointer);
  const activeStep = pointer ? (hoveredNote?.note.step ?? stepAtX(grid, pointer.x, duration)) : undefined;
  const leftAt = (step: number, offset = 0) => `${((grid[step]! + offset - bounds.contentX) / contentWidth) * 100}%`;
  const position = ({ step, pitch }: { step: number; pitch: number }) => ({
    left: leftAt(step),
    top: `${((pitchY(bounds, pitch) - targetTop) / targetHeight) * 100}%`,
  });

  function pointFromEvent(event: MouseEvent<HTMLButtonElement>): ScorePoint {
    const rect = event.currentTarget.getBoundingClientRect();
    return {
      x: bounds.contentX + ((event.clientX - rect.left) / rect.width) * contentWidth,
      y: targetTop + ((event.clientY - rect.top) / rect.height) * targetHeight,
    };
  }

  function edit(event: MouseEvent<HTMLButtonElement>): void {
    let { step, pitch } = cursor;
    let hit: DemoNoteSelection | undefined;
    if (event.detail !== 0) {
      const point = pointFromEvent(event);
      hit = noteNearPoint(bounds, grid, notes, point);
      step = stepAtX(grid, point.x, duration);
      pitch = pitchAtY(bounds, point.y);
    } else {
      hit = notes.find(({ note }) => note.step === step && note.pitch === pitch);
      step = snapStep(step, duration);
    }
    if (hit) {
      setCursor({ step: hit.note.step, pitch: hit.note.pitch });
      onSelect(hit);
      return;
    }
    setCursor({ step, pitch });
    onWrite(staff, { measure: bounds.index, step, pitch, duration });
  }

  function handleKey(event: KeyboardEvent<HTMLButtonElement>): void {
    let { pitch, step } = cursor;
    switch (event.key) {
      case "ArrowLeft":
        step--;
        break;
      case "ArrowRight":
        step++;
        break;
      case "ArrowUp":
        pitch++;
        break;
      case "ArrowDown":
        pitch--;
        break;
      case "Backspace":
      case "Delete":
        event.preventDefault();
        onDelete();
        return;
      case "Escape":
        onSelect(null);
        return;
      default:
        return;
    }
    event.preventDefault();
    const next = { step: Math.max(0, Math.min(STEPS_PER_MEASURE - 1, step)), pitch: clampPitch(staff, pitch) };
    setCursor(next);
    onMove(
      `${STAVES[staff]!.label}, bar ${barNumber(bounds.index)}, beat ${1 + next.step / STEPS_PER_BEAT}: ${pitchLabel(next.pitch)}.`,
    );
  }

  return (
    <button
      type="button"
      className="score-demo-note-target"
      data-hover-note={Boolean(hoveredNote)}
      aria-label={`${STAVES[staff]!.label}, bar ${barNumber(bounds.index)}`}
      aria-describedby="score-demo-keyboard"
      style={{
        left: `${(bounds.contentX / width) * 100}%`,
        top: `${(targetTop / height) * 100}%`,
        width: `${(contentWidth / width) * 100}%`,
        height: `${(targetHeight / height) * 100}%`,
      }}
      onClick={edit}
      onKeyDown={handleKey}
      onPointerMove={(event) => {
        if (event.pointerType === "mouse") setPointer(pointFromEvent(event));
      }}
      onPointerLeave={() => setPointer(null)}
    >
      {activeStep !== undefined && (
        <span className="score-demo-ruler" aria-hidden="true">
          {grid.map((_, step) => (
            <span
              key={step}
              className="score-demo-ruler-tick"
              data-active={step === activeStep}
              data-level={step % STEPS_PER_BEAT === 0 ? "beat" : step % (STEPS_PER_BEAT / 2) === 0 ? "half" : "sub"}
              style={{ left: leftAt(step) }}
            />
          ))}
        </span>
      )}
      {!hoveredNote && activeStep !== undefined && (
        <span className="score-demo-note-guide" aria-hidden="true" style={{ left: leftAt(activeStep) }} />
      )}
      {selection && (
        <span
          className="score-demo-note-selection"
          aria-hidden="true"
          style={{
            ...position(selection.note),
            left: leftAt(selection.note.step, noteheadWidth(bounds) / 2),
            width: `${((noteheadWidth(bounds) + staffSpace * 0.65) / contentWidth) * 100}%`,
          }}
        />
      )}
      <span className="score-demo-note-cursor" aria-hidden="true" style={position(cursor)} />
    </button>
  );
}
