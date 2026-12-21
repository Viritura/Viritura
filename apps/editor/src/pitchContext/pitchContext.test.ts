import { afterEach, describe, expect, it, vi } from "vitest";
import { pitchToMidi, type Score } from "@viritura/core";
import { resolveDisplayKeyFifths, resolveDisplayTransposition } from "./index";
import { activePerformerPartIndex } from "../score/performerActivePart";
import { resolveEntryPitch } from "../commands/transposeCommands";
import { handleMidiNoteEntry, handleNoteEntry } from "../keyboard/noteEntryHandler";
import type { KeyboardHandlerContext } from "../keyboard/types";
import { useNoteInputStore, type NoteInputState } from "../store/noteInputStore";

const PICCOLO = 0;
const CLARINET = 1;
const FLUTE = 2;

function emptyMeasures() {
  return [0, 1, 2].map(() => ({ sequences: [{ content: [] }] }));
}

/** One player: piccolo in bar 1, clarinet in B-flat in bar 2, flute from bar 3, on one shared staff. */
function changingScore(): Score {
  return {
    mnx: { version: 1 },
    global: {
      measures: [{ id: "m1", time: { count: 4, unit: 4 }, key: { fifths: 0 } }, { id: "m2" }, { id: "m3" }],
    },
    scores: [{ useWritten: false }, { useWritten: true }],
    parts: [
      {
        id: "picc",
        transposition: { interval: { halfSteps: -12, staffDistance: -7 }, prefersWrittenPitches: true },
        _x: { viritura: { instrumentId: "wind.flutes.flute.piccolo" } },
        measures: emptyMeasures(),
      },
      {
        id: "cl",
        transposition: { interval: { halfSteps: 2, staffDistance: 1 } },
        _x: { viritura: { instrumentId: "wind.reed.clarinet.bflat" } },
        measures: emptyMeasures(),
      },
      { id: "fl", _x: { viritura: { instrumentId: "wind.flutes.flute" } }, measures: emptyMeasures() },
    ],
    performers: [
      {
        parts: ["picc", "cl", "fl"],
        instrumentChanges: [
          { location: { measure: "m1", position: { fraction: [0, 1] } }, part: "picc" },
          { location: { measure: "m2", position: { fraction: [0, 1] } }, part: "cl" },
          { location: { measure: "m3", position: { fraction: [0, 1] } }, part: "fl" },
        ],
      },
    ],
  };
}

function entryHarness(initialScore: Score, measureIndex = 1, scoreIndex = 1) {
  let score = initialScore;
  const input: NoteInputState = {
    ...useNoteInputStore.getState(),
    active: true,
    currentAccidental: null,
    lastPitch: { step: "C", octave: 5 } as const,
    cursorPosition: { partIndex: 0, staffIndex: 0, measureIndex, beatPosition: 0 },
  };
  const setLastPitch = vi.fn();
  const setCursor = vi.fn();
  const previewPitch = vi.fn();
  const ctx: KeyboardHandlerContext = {
    getScore: () => score,
    getNoteInput: () => input,
    getSelection: () => ({ kind: "none" }),
    getNavIndex: () => null,
    getConfig: () => ({
      canvasRef: { current: null },
      currentZoom: 1,
      selectedScoreIndex: scoreIndex,
      onNewScore: vi.fn(),
      onShowHelp: vi.fn(),
      onOpenFile: vi.fn(),
      onSave: vi.fn(),
      onSaveAs: vi.fn(),
      onCopy: vi.fn(),
      onCut: vi.fn(),
      onPaste: vi.fn(),
    }),
    updateScore: (next) => {
      score = next;
    },
    commitPatches: vi.fn(),
    selectElement: vi.fn(),
    selectRange: vi.fn(),
    extendSelection: vi.fn(),
    clearSelection: vi.fn(),
    toggleNoteInput: vi.fn(),
    setDuration: vi.fn(),
    toggleRest: vi.fn(),
    toggleDot: vi.fn(),
    incrementDot: vi.fn(),
    setGraceType: vi.fn(),
    toggleGraceActive: vi.fn(),
    toggleSlur: vi.fn(),
    toggleTie: vi.fn(),
    setLastPitch,
    setCursor,
    setSlurStart: vi.fn(),
    clearSlurStart: vi.fn(),
    setVoice: vi.fn(),
    setAccidental: vi.fn(),
    toggleChordLock: vi.fn(),
    setChordLock: vi.fn(),
    setRhythmSource: vi.fn(),
    previewPitch,
    undo: vi.fn(),
    redo: vi.fn(),
  };
  return { ctx, input, setLastPitch, setCursor, previewPitch, getScore: () => score };
}

afterEach(() => vi.useRealTimers());

describe("per-position editor pitch context", () => {
  it("uses each performer part's own transposition", () => {
    const score = changingScore();
    expect(resolveEntryPitch({ step: "C", octave: 5 }, score, PICCOLO, 0, 0).sounding).toEqual({
      step: "C",
      octave: 6,
    });
    expect(resolveEntryPitch({ step: "C", octave: 5 }, score, CLARINET, 0, 1, [0, 1], 1).sounding).toEqual({
      step: "B",
      octave: 4,
      alter: -1,
    });
    expect(resolveEntryPitch({ step: "C", octave: 5 }, score, FLUTE, 0, 2, [0, 1], 1).sounding).toEqual({
      step: "C",
      octave: 5,
    });
  });

  it("respects concert display and the part's prefersWrittenPitches", () => {
    const score = changingScore();
    expect(resolveDisplayTransposition(score, CLARINET, 1)).toBeUndefined();
    score.parts[CLARINET]!.transposition = {
      interval: { halfSteps: 2, staffDistance: 1 },
      prefersWrittenPitches: true,
    };
    expect(resolveEntryPitch({ step: "C", octave: 5 }, score, CLARINET, 0, 1).sounding).toEqual({
      step: "B",
      octave: 4,
      alter: -1,
    });
  });

  it("routes a shared performer staff to the part active at the edited position", () => {
    const score = changingScore();
    score.performers![0]!.instrumentChanges![1]!.location.position = { fraction: [1, 2] };
    expect(activePerformerPartIndex(score, PICCOLO, 1, [1, 4])).toBe(PICCOLO);
    expect(activePerformerPartIndex(score, PICCOLO, 1, [1, 2])).toBe(CLARINET);
    expect(activePerformerPartIndex(score, FLUTE, 2)).toBe(FLUTE);
    expect(activePerformerPartIndex(score, CLARINET, 0)).toBe(PICCOLO);
    delete score.performers;
    expect(activePerformerPartIndex(score, CLARINET, 0)).toBe(CLARINET);
  });

  it("uses diatonic spelling and the active key flip for displayed keys", () => {
    expect(resolveDisplayKeyFifths(0, { interval: { halfSteps: 3, staffDistance: 2 } })).toBe(-3);
    expect(resolveDisplayKeyFifths(5, { interval: { halfSteps: 2, staffDistance: 1 }, keyFifthsFlipAt: 6 })).toBe(-5);
    expect(resolveDisplayKeyFifths(5, { interval: { halfSteps: 2, staffDistance: 1 }, keyFifthsFlipAt: 7 })).toBe(-5);
    expect(resolveDisplayKeyFifths(7, { interval: { halfSteps: 2, staffDistance: 1 } })).toBe(9);
    expect(resolveDisplayKeyFifths(0, { interval: { halfSteps: 6, staffDistance: 3 } })).toBe(6);
    expect(resolveDisplayKeyFifths(0, { interval: { halfSteps: 6, staffDistance: 4 } })).toBe(-6);
    expect(resolveDisplayKeyFifths(-7, { interval: { halfSteps: -2, staffDistance: -1 }, keyFifthsFlipAt: 7 })).toBe(
      -9,
    );
    expect(resolveDisplayKeyFifths(-2, { interval: { halfSteps: -12, staffDistance: -7 } })).toBe(-2);
  });

  it("enters written C5 on the shared staff into the clarinet part it switched to", () => {
    vi.useFakeTimers();
    const harness = entryHarness(changingScore());
    harness.input.currentAccidental = "natural";
    handleNoteEntry("C", false, harness.ctx);
    vi.runAllTimers();
    const score = harness.getScore();
    expect(score.parts[PICCOLO]!.measures[1]!.sequences[0]!.content).toEqual([]);
    const pitch = score.parts[CLARINET]!.measures[1]!.sequences[0]!.content[0]!.notes![0]!.pitch;
    expect(pitch).toEqual({ step: "B", octave: 4, alter: -1 });
    expect(harness.previewPitch).toHaveBeenCalledExactlyOnceWith(pitch, CLARINET);
    expect(pitchToMidi(harness.previewPitch.mock.calls[0]![0])).toBe(70);
    expect(harness.setLastPitch).toHaveBeenCalledWith({ step: "C", octave: 5, alter: 0 });
    expect(harness.setCursor).toHaveBeenCalledWith(
      expect.objectContaining({ partIndex: CLARINET, staffIndex: 0, measureIndex: 1, beatPosition: 1 }),
    );
  });

  it("keeps concert entry unchanged after the switch", () => {
    vi.useFakeTimers();
    const harness = entryHarness(changingScore(), 1, 0);
    handleNoteEntry("C", false, harness.ctx);
    vi.runAllTimers();
    expect(harness.getScore().parts[CLARINET]!.measures[1]!.sequences[0]!.content[0]!.notes![0]!.pitch).toEqual({
      step: "C",
      octave: 5,
    });
    expect(harness.previewPitch).toHaveBeenCalledExactlyOnceWith({ step: "C", octave: 5 }, CLARINET);
  });

  it("uses the active written key's C-sharp by default instead of the piccolo's octave transposition", () => {
    vi.useFakeTimers();
    const harness = entryHarness(changingScore());
    handleNoteEntry("C", false, harness.ctx);
    vi.runAllTimers();
    expect(harness.getScore().parts[CLARINET]!.measures[1]!.sequences[0]!.content[0]!.notes![0]!.pitch).toEqual({
      step: "B",
      octave: 4,
    });
    expect(harness.setLastPitch).toHaveBeenCalledWith({ step: "C", octave: 5, alter: 1 });
  });

  it("previews piccolo's sounding octave once while retaining written octave memory", () => {
    vi.useFakeTimers();
    const harness = entryHarness(changingScore(), 0, 0);
    handleNoteEntry("C", false, harness.ctx);
    vi.runAllTimers();
    expect(harness.previewPitch).toHaveBeenCalledExactlyOnceWith({ step: "C", octave: 6 }, PICCOLO);
    expect(harness.setLastPitch).toHaveBeenCalledWith({ step: "C", octave: 5 });
  });

  it("enters a key-default flat using the active part's enharmonic flip", () => {
    vi.useFakeTimers();
    const score = changingScore();
    score.global.measures[0]!.key = { fifths: 5 };
    score.parts[CLARINET]!.transposition = { interval: { halfSteps: 2, staffDistance: 1 }, keyFifthsFlipAt: 6 };
    const harness = entryHarness(score);
    handleNoteEntry("B", false, harness.ctx);
    vi.runAllTimers();
    expect(harness.setLastPitch).toHaveBeenCalledWith({ step: "B", octave: 4, alter: -1 });
    expect(harness.previewPitch).toHaveBeenCalledExactlyOnceWith({ step: "A", octave: 4, alter: -1 }, CLARINET);
  });

  it("recovers written octave memory for MIDI entry from the active clarinet rather than the piccolo", () => {
    const harness = entryHarness(changingScore());
    handleMidiNoteEntry(60, harness.ctx);
    expect(harness.setLastPitch).toHaveBeenCalledWith({ step: "D", octave: 4 });
    expect(
      pitchToMidi(harness.getScore().parts[CLARINET]!.measures[1]!.sequences[0]!.content[0]!.notes![0]!.pitch),
    ).toBe(60);
  });
});
