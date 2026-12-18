import { useCallback, useEffect, useState } from "react";
import { loadEngine, type Engine } from "@viritura/score-engine";
import { SCORE_ENGINE_ASSET_BASE_URL } from "../scoreEngineAssets";
import { CondensingCanvas } from "./CondensingCanvas";
import {
  DURATIONS,
  INITIAL_SCORE,
  STAFF_LABELS,
  STEPS_PER_BEAT,
  pitchLabel,
  writeNote,
  type DemoDuration,
  type DemoNote,
  type DemoStaff,
} from "./condensingScore";

const INITIAL_MESSAGE = "Try adding a note in the empty second bar.";

export function InteractiveScoreDemo({ onSettled }: { readonly onSettled: () => void }) {
  const [engine, setEngine] = useState<Engine | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [score, setScore] = useState(INITIAL_SCORE);
  const [duration, setDuration] = useState<DemoDuration>(DURATIONS[2]);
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
    setScore((previous) => writeNote(previous, staff, note));
    const target = staff === 0 ? "both flutes" : STAFF_LABELS[staff];
    setMessage(
      `${note.duration.label} note ${pitchLabel(note.pitch)} in ${target}, bar ${note.measure + 1}, beat ${1 + note.step / STEPS_PER_BEAT}.`,
    );
  }

  return (
    <div className="score-demo-interactive">
      <div className="score-demo-controls">
        <div className="score-demo-durations" role="group" aria-label="Note duration">
          {DURATIONS.map((option) => (
            <button
              key={option.base}
              type="button"
              aria-pressed={option === duration}
              onClick={() => setDuration(option)}
            >
              {option.label}
            </button>
          ))}
        </div>
        <button
          type="button"
          disabled={score === INITIAL_SCORE}
          onClick={() => {
            setScore(INITIAL_SCORE);
            setMessage(INITIAL_MESSAGE);
          }}
        >
          Reset score
        </button>
      </div>
      <p className="vi-visually-hidden" id="score-demo-keyboard">
        Use left and right arrows to move in time, up and down arrows to change pitch, and Enter or Space to add a note.
      </p>
      <CondensingCanvas
        engine={engine}
        score={score}
        duration={duration}
        onWrite={addNote}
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
