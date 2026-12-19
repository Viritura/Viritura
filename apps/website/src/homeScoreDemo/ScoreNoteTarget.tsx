import { useState, type KeyboardEvent, type MouseEvent } from "react";
import type { MeasureGeometry } from "@viritura/score-engine";
import { BeatRuler } from "./BeatRuler";
import {
  RULER_STEP,
  STAVES,
  barLabel,
  beatLabel,
  clampPitch,
  fits,
  keyAlter,
  measureSteps,
  newNote,
  pitchLabel,
  snapStep,
  type DemoDuration,
  type DurationBase,
  type DemoNote,
  type DemoNoteSelection,
  type DemoStaff,
} from "./condensingScore";
import {
  middleLinePitch,
  notesNearPoint,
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
  readonly boardTop: number;
  readonly duration: DemoDuration;
  readonly writing: boolean;
  readonly onWrite: (staff: DemoStaff, note: DemoNote) => void;
  readonly onSelect: (selection: DemoNoteSelection | null) => void;
  readonly onDelete: () => void;
  readonly onEscape: () => void;
  readonly onMove: (message: string) => void;
}

// SMuFL standalone half, quarter, eighth and sixteenth notes (stem up).
const GHOST_GLYPHS: Record<DurationBase, string> = {
  half: "\uE1D3",
  quarter: "\uE1D5",
  eighth: "\uE1D7",
  "16th": "\uE1D9",
};

function GhostNote({
  bounds,
  x,
  pitch,
  top,
  width,
  height,
  duration,
  keyboard,
}: {
  readonly bounds: MeasureGeometry;
  readonly x: number;
  readonly pitch: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
  readonly duration: DemoDuration;
  readonly keyboard: boolean;
}) {
  const y = pitchY(bounds, pitch) - top;
  const space = bounds.height / 4;
  const middle = middleLinePitch(bounds);
  const fromMiddle = pitch - middle;
  const lines = Array.from(
    { length: Math.max(0, Math.floor(Math.abs(fromMiddle) / 2) - 2) },
    (_, index) => pitchY(bounds, middle + Math.sign(fromMiddle) * (6 + index * 2)) - top,
  );
  return (
    <svg className="score-demo-ghost" data-keyboard={keyboard} aria-hidden="true" viewBox={`0 0 ${width} ${height}`}>
      {lines.map((line) => (
        <line key={line} x1={x - space * 0.25} x2={x + space * 1.45} y1={line} y2={line} />
      ))}
      <text x={x} y={y} fontSize={4 * space}>
        {GHOST_GLYPHS[duration.base]}
      </text>
      {duration.dots > 0 && (
        <text x={x + space * 1.6} y={y - (pitch % 2 === middle % 2 ? space / 2 : 0)} fontSize={4 * space}>
          {"\uE1E7"}
        </text>
      )}
    </svg>
  );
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
  boardTop,
  duration,
  writing,
  onWrite,
  onSelect,
  onDelete,
  onEscape,
  onMove,
}: ScoreNoteTargetProps) {
  const [cursor, setCursor] = useState(() => ({ step: 0, pitch: middleLinePitch(bounds) }));
  const [pointer, setPointer] = useState<ScorePoint | null>(null);
  const [focused, setFocused] = useState(false);
  const [pickedHead, setPickedHead] = useState<{ note: DemoNote; offset: number } | null>(null);
  const staffSpace = bounds.height / 4;
  const { minPitch, maxPitch } = STAVES[staff]!.clef;
  const targetTop = Math.max(band.top, pitchY(bounds, maxPitch) - staffSpace);
  const targetBottom = Math.min(band.bottom, pitchY(bounds, minPitch) + staffSpace);
  const targetHeight = targetBottom - targetTop;
  const contentWidth = bounds.x + bounds.width - bounds.contentX;
  const hits = !writing && pointer ? notesNearPoint(bounds, grid, notes, pointer) : [];
  const hoveredNote = hits[0];
  const ghost =
    writing && (pointer || focused) && fits(duration, bounds.index)
      ? pointer
        ? { step: stepAtX(grid, pointer.x - noteheadWidth(bounds) / 2, duration), pitch: pitchAtY(bounds, pointer.y) }
        : { step: snapStep(cursor.step, duration, bounds.index), pitch: cursor.pitch }
      : null;

  function pointFromEvent(event: MouseEvent<HTMLButtonElement>): ScorePoint {
    const rect = event.currentTarget.getBoundingClientRect();
    return {
      x: bounds.contentX + ((event.clientX - rect.left) / rect.width) * contentWidth,
      y: targetTop + ((event.clientY - rect.top) / rect.height) * targetHeight,
    };
  }

  function edit(event: MouseEvent<HTMLButtonElement>): void {
    const point = event.detail ? pointFromEvent(event) : undefined;
    if (!writing) {
      if (!point) {
        onSelect(selection ?? [...notes].sort((a, b) => a.note.step - b.note.step)[0] ?? null);
        return;
      }
      const nearest = notesNearPoint(bounds, grid, notes, point);
      const first = nearest[0]?.selection.note;
      if (!first) {
        onSelect(null);
        return;
      }
      const candidates = nearest.filter(
        ({ selection: { note } }) => note.step === first.step && note.pitch === first.pitch,
      );
      const index = candidates.findIndex(({ selection: candidate }) => candidate.note === selection?.note);
      const hit = candidates[(index + 1) % candidates.length]!;
      setPickedHead({ note: hit.selection.note, offset: hit.headOffset });
      onSelect(hit.selection);
      return;
    }
    if (!fits(duration, bounds.index)) {
      onMove(`A ${duration.label.toLowerCase()} note does not fit in ${barLabel(bounds.index)}.`);
      return;
    }
    const step = point
      ? stepAtX(grid, point.x - noteheadWidth(bounds) / 2, duration)
      : snapStep(cursor.step, duration, bounds.index);
    const pitch = point ? pitchAtY(bounds, point.y) : cursor.pitch;
    setCursor({ step, pitch });
    setPointer(null);
    onWrite(staff, newNote(bounds.index, step, pitch, duration));
  }

  function handleKey(event: KeyboardEvent<HTMLButtonElement>): void {
    if (!writing && (event.key === "ArrowLeft" || event.key === "ArrowRight")) {
      event.preventDefault();
      const ordered = [...notes].sort((a, b) => a.note.step - b.note.step || a.note.pitch - b.note.pitch);
      const index = ordered.findIndex(({ note }) => note === selection?.note);
      const next =
        index < 0 ? (event.key === "ArrowLeft" ? ordered.length - 1 : 0) : index + (event.key === "ArrowLeft" ? -1 : 1);
      if (ordered[next]) {
        setPickedHead(null);
        onSelect(ordered[next]);
      }
      return;
    }
    let { pitch } = cursor;
    let step = Math.round(cursor.step / RULER_STEP) * RULER_STEP;
    switch (event.key) {
      case "ArrowLeft":
        step -= RULER_STEP;
        break;
      case "ArrowRight":
        step += RULER_STEP;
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
        onEscape();
        return;
      default:
        return;
    }
    if (!writing) return;
    event.preventDefault();
    setPointer(null);
    const next = {
      step: fits(duration, bounds.index)
        ? snapStep(step, duration, bounds.index)
        : Math.max(0, Math.min(measureSteps(bounds.index) - RULER_STEP, step)),
      pitch: clampPitch(staff, pitch),
    };
    setCursor(next);
    onMove(
      `${STAVES[staff]!.label}, ${barLabel(bounds.index)}, ${beatLabel(next.step)}: ${pitchLabel(next.pitch, keyAlter(bounds.index, next.pitch))}.`,
    );
  }

  return (
    <button
      type="button"
      className="score-demo-note-target"
      data-hover-note={Boolean(hoveredNote)}
      data-writing={writing}
      aria-label={`${STAVES[staff]!.label}, ${barLabel(bounds.index)}`}
      aria-describedby="score-demo-keyboard"
      style={{
        left: `${(bounds.contentX / width) * 100}%`,
        top: `${((targetTop - boardTop) / height) * 100}%`,
        width: `${(contentWidth / width) * 100}%`,
        height: `${(targetHeight / height) * 100}%`,
      }}
      onClick={edit}
      onKeyDown={handleKey}
      onFocus={() => setFocused(true)}
      onBlur={() => setFocused(false)}
      onPointerMove={(event) => {
        if (event.pointerType === "mouse") setPointer(pointFromEvent(event));
      }}
      onPointerLeave={() => setPointer(null)}
    >
      {ghost && (
        <>
          <BeatRuler
            grid={grid}
            notes={notes}
            activeStep={ghost.step}
            durationSteps={duration.steps}
            contentX={bounds.contentX}
            width={contentWidth}
            top={bounds.y + bounds.height + staffSpace * 1.5 - targetTop}
            height={targetHeight}
            spatium={staffSpace}
            keyboard={!pointer}
          />
          <GhostNote
            bounds={bounds}
            duration={duration}
            height={targetHeight}
            keyboard={!pointer}
            pitch={ghost.pitch}
            top={targetTop}
            width={contentWidth}
            x={grid[ghost.step]! - bounds.contentX}
          />
        </>
      )}
      {selection && (
        <svg className="score-demo-note-selection" aria-hidden="true" viewBox={`0 0 ${contentWidth} ${targetHeight}`}>
          <text
            x={
              grid[selection.note.step]! -
              bounds.contentX +
              (pickedHead?.note === selection.note ? pickedHead.offset : 0)
            }
            y={pitchY(bounds, selection.note.pitch) - targetTop}
            fontSize={4 * staffSpace}
          >
            {selection.note.duration.base === "half" ? "\uE0A3" : "\uE0A4"}
          </text>
        </svg>
      )}
    </button>
  );
}
