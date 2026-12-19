import { useCallback, useEffect, useState } from "react";
import { loadEngine, type Engine } from "@viritura/score-engine";
import { Button, TooltipPrimitives } from "@viritura/ui";
import { SCORE_ENGINE_ASSET_BASE_URL } from "../scoreEngineAssets";
import { CondensingCanvas } from "./CondensingCanvas";
import {
  CONDENSING_ROUTES,
  DURATIONS,
  INITIAL_SCORE,
  barLabel,
  beatLabel,
  deleteNote,
  describeParts,
  noteEntryStaff,
  pitchLabel,
  withDot,
  writeNote,
  type DemoDurationOption,
  type DemoNote,
  type DemoNoteSelection,
  type CondensedRoute,
  type DemoStaff,
  STAVES,
} from "./condensingScore";

const INITIAL_MESSAGE = "Pick a note length to write, or click a note to select it.";

export function InteractiveScoreDemo({ onSettled }: { readonly onSettled: () => void }) {
  const [engine, setEngine] = useState<Engine | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [score, setScore] = useState(INITIAL_SCORE);
  const [baseDuration, setBaseDuration] = useState<DemoDurationOption>(DURATIONS[1]);
  const [dotted, setDotted] = useState(false);
  const [writing, setWriting] = useState(false);
  const [condensedRoute, setCondensedRoute] = useState<CondensedRoute>(0);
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

  function startWriting(): void {
    setWriting(true);
    setSelection(null);
    setMessage("Hover over a staff to preview a note. Click to write it.");
  }

  function startSelecting(): void {
    setWriting(false);
    selectNote(null);
  }

  function addNote(staff: DemoStaff, note: DemoNote): void {
    const targetStaff = noteEntryStaff(staff, condensedRoute);
    setSelection(null);
    setScore((previous) => writeNote(previous, targetStaff, note));
    const target = describeParts(STAVES[targetStaff]!.parts);
    setMessage(
      `${note.duration.label} note ${pitchLabel(note.pitch, note.alter)} in ${target}, ${barLabel(note.measure)}, ${beatLabel(note.step)}.`,
    );
  }

  function selectNote(next: DemoNoteSelection | null): void {
    setSelection(next);
    if (!next) {
      setMessage(INITIAL_MESSAGE);
      return;
    }
    const { note, parts } = next;
    const target = describeParts(parts);
    setMessage(
      `Selected ${pitchLabel(note.pitch, note.alter)} in ${target}, ${barLabel(note.measure)}, ${beatLabel(note.step)}.`,
    );
  }

  function deleteSelectedNote(): void {
    if (!selection) return;
    setScore((previous) => deleteNote(previous, selection));
    setSelection(null);
    setMessage(
      `Deleted ${pitchLabel(selection.note.pitch, selection.note.alter)} from ${describeParts(selection.parts)}.`,
    );
  }

  return (
    <div className="score-demo-interactive">
      <TooltipPrimitives.Provider delayDuration={400} skipDelayDuration={100}>
        <div className="score-demo-controls">
          <div className="score-demo-durations" role="group" aria-label="Score editing tools">
            <Button label="Select" active={!writing} onClick={startSelecting} />
            {DURATIONS.map((option) => (
              <Button
                key={option.label}
                label={option.glyph}
                ariaLabel={`${option.label} note`}
                active={writing && option === baseDuration}
                useBravura
                tooltip={`${option.label} note`}
                onClick={() => {
                  setBaseDuration(option);
                  setDotted(false);
                  startWriting();
                }}
              />
            ))}
            <Button
              ariaLabel="Augmentation dot"
              active={dotted}
              tooltip="Toggle augmentation dot"
              useBravura
              onClick={() => {
                setDotted((isDotted) => !isDotted);
                startWriting();
              }}
            >
              <svg aria-hidden="true" width="0.68em" height="0.85em" viewBox="0 0 16.3 20.4" fontFamily="Bravura">
                <text y="16.7" fontSize="24" fill="currentColor">
                  {"\uECA5"}
                </text>
                <text x="12" y="16.7" fontSize="24" fill="currentColor">
                  {"\uECB7"}
                </text>
              </svg>
            </Button>
          </div>
          <div className="score-demo-routing" role="group" aria-label="Condensed staff note routing">
            <span>Condensed staves</span>
            {CONDENSING_ROUTES.map(({ route, label, target }) => (
              <Button
                key={route}
                label={label}
                ariaLabel={`${label} Write to ${target}`}
                tooltip={`Write to ${target}`}
                active={condensedRoute === route}
                size="sm"
                onClick={() => {
                  setCondensedRoute(route);
                  startWriting();
                  setMessage(`Notes added on a condensed staff will go to ${target}.`);
                }}
              />
            ))}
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
                startSelecting();
              }}
            >
              Reset score
            </button>
          </div>
        </div>
      </TooltipPrimitives.Provider>
      <p className="vi-visually-hidden" id="score-demo-keyboard">
        In Select mode, use left and right arrows to step through notes. In note entry, use left and right arrows to
        move in time and up and down arrows to change pitch. Press Enter or Space to select or write. Press Delete or
        Backspace to remove the selected note, or Escape to return to Select mode.
      </p>
      <CondensingCanvas
        engine={engine}
        score={score}
        duration={withDot(baseDuration, dotted)}
        writing={writing}
        selection={selection}
        onWrite={addNote}
        onSelect={selectNote}
        onDelete={deleteSelectedNote}
        onEscape={startSelecting}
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
