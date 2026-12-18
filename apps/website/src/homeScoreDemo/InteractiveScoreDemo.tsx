import { useCallback, useEffect, useState } from "react";
import { loadEngine, type Engine } from "@viritura/score-engine";
import { Tooltip, TooltipPrimitives } from "@viritura/ui";
import { SCORE_ENGINE_ASSET_BASE_URL } from "../scoreEngineAssets";
import { CondensingCanvas } from "./CondensingCanvas";
import {
  DURATIONS,
  INITIAL_SCORE,
  STAFF_LABELS,
  STEPS_PER_BEAT,
  deleteNote,
  pitchLabel,
  writeNote,
  type DemoDuration,
  type DemoNote,
  type DemoNoteSelection,
  type DemoStaff,
} from "./condensingScore";

const INITIAL_MESSAGE = "Add a note in the empty second bar, or select a note to delete it.";

export function InteractiveScoreDemo({ onSettled }: { readonly onSettled: () => void }) {
  const [engine, setEngine] = useState<Engine | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [score, setScore] = useState(INITIAL_SCORE);
  const [duration, setDuration] = useState<DemoDuration>(DURATIONS[2]);
  const [selection, setSelection] = useState<DemoNoteSelection | null>(null);
  const [message, setMessage] = useState(INITIAL_MESSAGE);

  const showError = useCallback(
    (reason: string) => {
      setError(reason);
      onSettled();
    },
    [onSettled],
  );

  useEffect(() => {
    let active = true;
    void loadEngine({ assetBaseUrl: SCORE_ENGINE_ASSET_BASE_URL }).then(
      (loaded) => {
        if (active) setEngine(loaded);
      },
      (reason: unknown) => {
        if (active) showError(reason instanceof Error ? reason.message : String(reason));
      },
    );
    return () => {
      active = false;
    };
  }, [showError]);

  if (error) return <p className="score-demo-error">Unable to load the interactive score: {error}</p>;
  if (!engine) return <p className="score-demo-loading">Engraving score...</p>;

  function addNote(staff: DemoStaff, note: DemoNote): void {
    setSelection(null);
    setScore((previous) => writeNote(previous, staff, note));
    const target = staff === 0 ? "both flutes" : STAFF_LABELS[staff];
    setMessage(
      `${note.duration.label} note ${pitchLabel(note.pitch)} in ${target}, bar ${note.measure + 1}, beat ${1 + note.step / STEPS_PER_BEAT}.`,
    );
  }

  function selectNote(next: DemoNoteSelection | null): void {
    setSelection(next);
    if (!next) {
      setMessage(INITIAL_MESSAGE);
      return;
    }
    const { note, parts } = next;
    const target = parts.length === 2 ? "both flutes" : parts[0] === "flute1" ? "Flute 1" : "Flute 2";
    setMessage(
      `Selected ${pitchLabel(note.pitch)} in ${target}, bar ${note.measure + 1}, beat ${1 + note.step / STEPS_PER_BEAT}.`,
    );
  }

  function deleteSelectedNote(): void {
    if (!selection) return;
    setScore((previous) => deleteNote(previous, selection));
    setSelection(null);
    setMessage(`Deleted ${pitchLabel(selection.note.pitch)}.`);
  }

  return (
    <div className="score-demo-interactive">
      <div className="score-demo-controls">
        <div className="score-demo-durations" role="group" aria-label="Note duration">
          <TooltipPrimitives.Provider delayDuration={400} skipDelayDuration={100}>
            {DURATIONS.map((option) => (
              <Tooltip key={option.base} content={`${option.label} note`}>
                <button
                  type="button"
                  aria-label={`${option.label} note`}
                  aria-pressed={option === duration}
                  onClick={() => setDuration(option)}
                >
                  <span aria-hidden="true">{option.glyph}</span>
                </button>
              </Tooltip>
            ))}
          </TooltipPrimitives.Provider>
        </div>
        <div className="score-demo-actions">
          <button type="button" aria-disabled={!selection} onClick={deleteSelectedNote}>
            Delete note
          </button>
          <button
            type="button"
            disabled={score === INITIAL_SCORE}
            onClick={() => {
              setScore(INITIAL_SCORE);
              selectNote(null);
            }}
          >
            Reset score
          </button>
        </div>
      </div>
      <p className="vi-visually-hidden" id="score-demo-keyboard">
        Use left and right arrows to move in time and up and down arrows to change pitch. Press Enter or Space to select
        a note or add one at an empty position. New notes snap to the chosen duration. Press Delete or Backspace to
        remove the selected note, or Escape to clear the selection.
      </p>
      <CondensingCanvas
        engine={engine}
        score={score}
        duration={duration}
        selection={selection}
        onWrite={addNote}
        onSelect={selectNote}
        onDelete={deleteSelectedNote}
        onMove={setMessage}
        onPaint={onSettled}
        onError={showError}
      />
      <p className="score-demo-status" role="status">
        {message}
      </p>
    </div>
  );
}
