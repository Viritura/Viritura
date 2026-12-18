import { describe, expect, it, vi } from "vitest";
import type { Score } from "@viritura/core";
import {
  adoptJustEnteredChord,
  handleMidiChordEntry,
  handleMidiNoteEntry,
  handleNoteEntry,
  observeNoteInputCursor,
  stepPastHeldChord,
} from "../keyboard/noteEntryHandler";
import { handleNoteInputKey, moveNoteInputCursor } from "../keyboard/noteInputHandlers";
import type { KeyboardHandlerContext } from "../keyboard/types";

const backspace = () => ({ key: "Backspace", preventDefault: () => {} }) as KeyboardEvent;

function makeScore(): Score {
  return {
    mnx: { version: 1 },
    global: { measures: [{ time: { count: 4, unit: 4 } }] },
    parts: [
      {
        name: "Piano",
        measures: [
          {
            sequences: [{ content: [], fullMeasure: { visualDuration: { base: "whole" } } }],
          },
        ],
      },
    ],
  };
}

describe("handleNoteEntry", () => {
  it("inserts the exact MIDI pitch and advances the note-input cursor", () => {
    let score = makeScore();
    const setCursor = vi.fn();
    const setLastPitch = vi.fn();
    const context = {
      getScore: () => score,
      getNoteInput: () => ({
        active: true,
        currentVoice: 1,
        currentDuration: "quarter",
        dotCount: 0,
        currentAccidental: null,
        isRest: false,
        currentGraceType: null,
        lastPitch: null,
        cursorPosition: { measureIndex: 0, beatPosition: 0, partIndex: 0, staffIndex: 0 },
        slurActive: false,
        slurStartEventId: null,
        chordLock: false,
        condensingRouting: null,
      }),
      getConfig: () => ({ selectedScoreIndex: 0 }),
      updateScore: (next: Score) => {
        score = next;
      },
      setCursor,
      setLastPitch,
      setAccidental: vi.fn(),
    } as unknown as KeyboardHandlerContext;

    handleMidiNoteEntry(61, context);

    expect(score.parts[0]!.measures[0]!.sequences[0]!.content[0]!.notes![0]!.pitch).toEqual({
      step: "C",
      octave: 4,
      alter: 1,
    });
    expect(setLastPitch).toHaveBeenCalledWith({ step: "C", octave: 4, alter: 1 });
    expect(setCursor).toHaveBeenCalledWith({
      measureIndex: 0,
      beatPosition: 1,
      partIndex: 0,
      staffIndex: 0,
    });
  });

  it("uses the previous note on the active staff instead of stale cross-staff octave memory", () => {
    let score = makeScore();
    score.parts[0]!.staves = 2;
    score.parts[0]!.measures[0]!.clefs = [
      { staff: 1, clef: { sign: "G", staffPosition: -2 } },
      { staff: 2, clef: { sign: "F", staffPosition: 2 } },
    ];
    score.parts[0]!.measures[0]!.sequences = [
      {
        staff: 1,
        content: [{ type: "event", duration: { base: "quarter" }, notes: [{ pitch: { step: "B", octave: 4 } }] }],
      },
      {
        staff: 2,
        content: [{ type: "event", duration: { base: "quarter" }, notes: [{ pitch: { step: "E", octave: 2 } }] }],
      },
    ];
    const context = {
      getScore: () => score,
      getNoteInput: () => ({
        active: true,
        currentVoice: 1,
        currentDuration: "quarter",
        dotCount: 0,
        currentAccidental: null,
        isRest: false,
        currentGraceType: null,
        lastPitch: { step: "B", octave: 4 },
        cursorPosition: { measureIndex: 0, beatPosition: 1, partIndex: 0, staffIndex: 1 },
        slurActive: false,
        slurStartEventId: null,
        chordLock: false,
        condensingRouting: null,
      }),
      getConfig: () => ({ selectedScoreIndex: 0 }),
      updateScore: (next: Score) => {
        score = next;
      },
      setCursor: vi.fn(),
      setLastPitch: vi.fn(),
      setAccidental: vi.fn(),
      previewPitch: vi.fn(),
    } as unknown as KeyboardHandlerContext;

    handleNoteEntry("F", false, context);

    expect(score.parts[0]!.measures[0]!.sequences[1]!.content[1]!.notes![0]!.pitch).toEqual({
      step: "F",
      octave: 2,
    });
  });

  it("spells black-key MIDI input with flats in a flat key signature", () => {
    let score = makeScore();
    score.global.measures[0]!.key = { fifths: -2 };
    const context = {
      getScore: () => score,
      getNoteInput: () => ({
        active: true,
        currentVoice: 1,
        currentDuration: "quarter",
        dotCount: 0,
        currentAccidental: null,
        isRest: false,
        currentGraceType: null,
        lastPitch: null,
        cursorPosition: { measureIndex: 0, beatPosition: 0, partIndex: 0, staffIndex: 0 },
        slurActive: false,
        slurStartEventId: null,
        chordLock: false,
        condensingRouting: null,
      }),
      getConfig: () => ({ selectedScoreIndex: 0 }),
      updateScore: (next: Score) => {
        score = next;
      },
      setCursor: vi.fn(),
      setLastPitch: vi.fn(),
      setAccidental: vi.fn(),
    } as unknown as KeyboardHandlerContext;

    handleMidiNoteEntry(61, context);

    expect(score.parts[0]!.measures[0]!.sequences[0]!.content[0]!.notes![0]!.pitch).toEqual({
      step: "D",
      octave: 4,
      alter: -1,
    });
  });

  it("commits a released MIDI chord in one score update and advances once", () => {
    let score = makeScore();
    const updateScore = vi.fn((next: Score) => {
      score = next;
    });
    const setCursor = vi.fn();
    const context = {
      getScore: () => score,
      getNoteInput: () => ({
        active: true,
        currentVoice: 1,
        currentDuration: "quarter",
        dotCount: 0,
        currentAccidental: null,
        isRest: false,
        currentGraceType: null,
        lastPitch: null,
        cursorPosition: { measureIndex: 0, beatPosition: 0, partIndex: 0, staffIndex: 0 },
        slurActive: false,
        slurStartEventId: null,
        chordLock: false,
        condensingRouting: null,
      }),
      getConfig: () => ({ selectedScoreIndex: 0 }),
      updateScore,
      setCursor,
      setLastPitch: vi.fn(),
      setAccidental: vi.fn(),
    } as unknown as KeyboardHandlerContext;

    handleMidiChordEntry([67, 60, 64], context);

    expect(updateScore).toHaveBeenCalledTimes(1);
    expect(
      score.parts[0]!.measures[0]!.sequences[0]!.content.filter((event) => event.type === "event" && event.notes),
    ).toHaveLength(1);
    expect(score.parts[0]!.measures[0]!.sequences[0]!.content[0]!.notes?.map((note) => note.pitch)).toEqual([
      { step: "C", octave: 4 },
      { step: "E", octave: 4 },
      { step: "G", octave: 4 },
    ]);
    expect(setCursor).toHaveBeenCalledTimes(1);
    expect(setCursor).toHaveBeenCalledWith({
      measureIndex: 0,
      beatPosition: 1,
      partIndex: 0,
      staffIndex: 0,
    });
  });

  it("clears an explicit accidental after inserting a pitched note", () => {
    let score = makeScore();
    const setAccidental = vi.fn();
    const context = {
      getScore: () => score,
      getNoteInput: () => ({
        active: true,
        currentVoice: 1,
        currentDuration: "quarter",
        dotCount: 0,
        currentAccidental: "sharp",
        isRest: false,
        currentGraceType: null,
        lastPitch: null,
        cursorPosition: { measureIndex: 0, beatPosition: 0, partIndex: 0, staffIndex: 0 },
        slurActive: false,
        slurStartEventId: null,
        chordLock: false,
        condensingRouting: null,
      }),
      getConfig: () => ({ selectedScoreIndex: 0 }),
      updateScore: (next: Score) => {
        score = next;
      },
      setCursor: vi.fn(),
      setLastPitch: vi.fn(),
      setAccidental,
      previewPitch: vi.fn(),
    } as unknown as KeyboardHandlerContext;

    handleNoteEntry("F", false, context);

    expect(setAccidental).toHaveBeenCalledWith(null);
    expect(score.parts[0]!.measures[0]!.sequences[0]!.content[0]!.notes![0]!.pitch).toMatchObject({
      step: "F",
      alter: 1,
    });
  });

  it("inherits an earlier accidental in the bar after the toolbar clears", () => {
    let score = makeScore();
    score.parts[0]!.measures[0]!.sequences[0] = {
      content: [
        {
          type: "event",
          duration: { base: "quarter" },
          notes: [{ pitch: { step: "F", octave: 4, alter: 1 } }],
        },
      ],
    };
    const context = {
      getScore: () => score,
      getNoteInput: () => ({
        active: true,
        currentVoice: 1,
        currentDuration: "quarter",
        dotCount: 0,
        currentAccidental: null,
        isRest: false,
        currentGraceType: null,
        lastPitch: { step: "F", octave: 4, alter: 1 },
        cursorPosition: { measureIndex: 0, beatPosition: 1, partIndex: 0, staffIndex: 0 },
        slurActive: false,
        slurStartEventId: null,
        chordLock: false,
        condensingRouting: null,
      }),
      getConfig: () => ({ selectedScoreIndex: 0 }),
      updateScore: (next: Score) => {
        score = next;
      },
      setCursor: vi.fn(),
      setLastPitch: vi.fn(),
      setAccidental: vi.fn(),
      previewPitch: vi.fn(),
    } as unknown as KeyboardHandlerContext;

    handleNoteEntry("F", false, context);

    expect(score.parts[0]!.measures[0]!.sequences[0]!.content[1]!.notes![0]!.pitch).toMatchObject({
      step: "F",
      octave: 4,
      alter: 1,
    });
  });

  it("resets automatic accidental inheritance when entry advances across a barline", () => {
    let score = makeScore();
    score.global.measures.push({});
    score.parts[0]!.measures = [
      {
        sequences: [
          {
            content: [
              {
                type: "event",
                duration: { base: "whole" },
                notes: [{ pitch: { step: "F", octave: 4, alter: 1 } }],
              },
            ],
          },
        ],
      },
      { sequences: [{ content: [], fullMeasure: { visualDuration: { base: "whole" } } }] },
    ];
    const context = {
      getScore: () => score,
      getNoteInput: () => ({
        active: true,
        currentVoice: 1,
        currentDuration: "quarter",
        dotCount: 0,
        currentAccidental: null,
        isRest: false,
        currentGraceType: null,
        lastPitch: { step: "F", octave: 4, alter: 1 },
        cursorPosition: { measureIndex: 0, beatPosition: 4, partIndex: 0, staffIndex: 0 },
        slurActive: false,
        slurStartEventId: null,
        chordLock: false,
        condensingRouting: null,
      }),
      getConfig: () => ({ selectedScoreIndex: 0 }),
      updateScore: (next: Score) => {
        score = next;
      },
      setCursor: vi.fn(),
      setLastPitch: vi.fn(),
      setAccidental: vi.fn(),
      previewPitch: vi.fn(),
    } as unknown as KeyboardHandlerContext;

    handleNoteEntry("F", false, context);

    const inserted = score.parts[0]!.measures[1]!.sequences[0]!.content[0]!.notes![0]!.pitch;
    expect(inserted).toMatchObject({ step: "F", octave: 4 });
    expect(inserted.alter).toBeUndefined();
  });

  function chordModeHarness() {
    const harness = {
      score: makeScore(),
      input: {
        active: true,
        currentVoice: 1 as const,
        currentDuration: "quarter" as import("@viritura/core").NoteValueBase,
        dotCount: 0 as const,
        currentAccidental: null,
        isRest: false,
        currentGraceType: null,
        lastPitch: null as import("@viritura/core").Pitch | null,
        cursorPosition: { measureIndex: 0, beatPosition: 0, partIndex: 0, staffIndex: 0 },
        slurActive: false,
        slurStartEventId: null,
        chordLock: true,
        condensingRouting: null,
      },
      context: null as unknown as KeyboardHandlerContext,
      chord(index: number): string[] | undefined {
        return harness.score.parts[0]!.measures[0]!.sequences[0]!.content[index]!.notes?.map(
          (note) => `${note.pitch.step}${note.pitch.octave}`,
        );
      },
    };
    harness.context = {
      getScore: () => harness.score,
      getNoteInput: () => harness.input,
      getConfig: () => ({ selectedScoreIndex: 0 }),
      updateScore: (next: Score) => {
        harness.score = next;
      },
      setCursor: (cursor: typeof harness.input.cursorPosition) => {
        harness.input.cursorPosition = cursor;
        observeNoteInputCursor(cursor);
      },
      setLastPitch: (pitch: import("@viritura/core").Pitch) => {
        harness.input.lastPitch = pitch;
      },
      setAccidental: vi.fn(),
      previewPitch: vi.fn(),
    } as unknown as KeyboardHandlerContext;
    return harness;
  }

  it("holds the chord-mode cursor on a new chord and stacks with octave memory", () => {
    const h = chordModeHarness();

    handleNoteEntry("C", true, h.context);
    expect(h.input.cursorPosition.beatPosition).toBe(0);
    handleNoteEntry("B", true, h.context);
    handleNoteEntry("A", true, h.context);
    handleNoteEntry("G", true, h.context);

    expect(h.chord(0)).toEqual(["C5", "B5", "A6", "G7"]);
    expect(h.input.lastPitch).toMatchObject({ step: "G", octave: 7 });
    expect(h.input.cursorPosition.beatPosition).toBe(0);

    moveNoteInputCursor("right", h.context);
    handleNoteEntry("F", true, h.context);
    expect(h.chord(1)).toEqual(["F5"]);
  });

  it("advances past the held chord by its written duration, then starts a new chord", () => {
    const h = chordModeHarness();
    h.input.currentDuration = "half";
    handleNoteEntry("C", true, h.context);
    handleNoteEntry("E", true, h.context);
    h.input.currentDuration = "quarter";

    moveNoteInputCursor("right", h.context);
    expect(h.input.cursorPosition.beatPosition).toBe(2);

    handleNoteEntry("D", true, h.context);
    handleNoteEntry("F", true, h.context);
    expect(h.chord(0)).toEqual(["C5", "E5"]);
    expect(h.chord(1)).toEqual(["D5", "F5"]);
    expect(h.input.cursorPosition.beatPosition).toBe(2);
  });

  it("steps past the held chord when chord mode is released", () => {
    const h = chordModeHarness();
    handleNoteEntry("C", true, h.context);
    handleNoteEntry("E", true, h.context);
    h.input.chordLock = false;

    stepPastHeldChord(h.context);
    expect(h.input.cursorPosition.beatPosition).toBe(1);
    stepPastHeldChord(h.context);
    expect(h.input.cursorPosition.beatPosition).toBe(1);
  });

  it("stacks a released MIDI chord at the held cursor in chord mode", () => {
    const h = chordModeHarness();
    handleMidiChordEntry([67, 60, 64], h.context);
    handleMidiNoteEntry(72, h.context);

    expect(h.chord(0)).toEqual(["C4", "E4", "G4", "C5"]);
    expect(h.input.cursorPosition.beatPosition).toBe(0);
  });

  it("adopts the note just entered when chord mode turns on, once", () => {
    const h = chordModeHarness();
    h.input.chordLock = false;
    handleNoteEntry("C", false, h.context);
    expect(h.input.cursorPosition.beatPosition).toBe(1);

    h.input.chordLock = true;
    adoptJustEnteredChord(h.context);
    expect(h.input.cursorPosition.beatPosition).toBe(0);
    handleNoteEntry("E", true, h.context);
    handleNoteEntry("G", true, h.context);
    expect(h.chord(0)).toEqual(["C5", "E5", "G5"]);

    h.input.chordLock = false;
    stepPastHeldChord(h.context);
    h.input.chordLock = true;
    adoptJustEnteredChord(h.context);
    expect(h.input.cursorPosition.beatPosition).toBe(1);
    handleNoteEntry("D", true, h.context);
    expect(h.chord(1)).toEqual(["D5"]);
  });

  it("does not adopt the previous note after the cursor has moved", () => {
    const h = chordModeHarness();
    h.input.chordLock = false;
    handleNoteEntry("C", false, h.context);
    moveNoteInputCursor("right", h.context);

    h.input.chordLock = true;
    adoptJustEnteredChord(h.context);
    expect(h.input.cursorPosition.beatPosition).toBe(2);
  });

  it("does not adopt the previous note after moving away and back", () => {
    const h = chordModeHarness();
    h.input.chordLock = false;
    handleNoteEntry("C", false, h.context);
    moveNoteInputCursor("right", h.context);
    moveNoteInputCursor("left", h.context);
    expect(h.input.cursorPosition.beatPosition).toBe(1);

    h.input.chordLock = true;
    adoptJustEnteredChord(h.context);
    expect(h.input.cursorPosition.beatPosition).toBe(1);
  });

  it("removes the last stacked pitch with Backspace in chord mode and keeps the cursor held", () => {
    const h = chordModeHarness();
    handleNoteEntry("C", true, h.context);
    handleNoteEntry("E", true, h.context);
    handleNoteEntry("G", true, h.context);

    handleNoteInputKey(backspace(), h.context);
    expect(h.chord(0)).toEqual(["C5", "E5"]);
    handleNoteInputKey(backspace(), h.context);
    handleNoteInputKey(backspace(), h.context);
    expect(h.score.parts[0]!.measures[0]!.sequences[0]!.content[0]).toMatchObject({ rest: {} });
    expect(h.input.cursorPosition.beatPosition).toBe(0);
  });

  it("returns to the previous chord with the left arrow in chord mode", () => {
    const h = chordModeHarness();
    handleNoteEntry("C", true, h.context);
    moveNoteInputCursor("right", h.context);
    h.input.currentDuration = "eighth";
    moveNoteInputCursor("left", h.context);
    expect(h.input.cursorPosition.beatPosition).toBe(0);

    handleNoteEntry("E", true, h.context);
    expect(h.chord(0)).toEqual(["C5", "E5"]);
  });

  it("places the Backspace cursor from the edited score before the store normalizes rests", () => {
    const h = chordModeHarness();
    h.input.chordLock = false;
    handleNoteEntry("C", false, h.context);
    handleNoteEntry("D", false, h.context);
    h.context.updateScore = (next: Score) => {
      // The document store pads the bar with rests in place.
      next.parts[0]!.measures[0]!.sequences[0]!.content.push({
        type: "event",
        duration: { base: "half", dots: 1 },
        rest: {},
      });
      h.score = next;
    };

    handleNoteInputKey(backspace(), h.context);
    expect(h.input.cursorPosition).toMatchObject({ measureIndex: 0, beatPosition: 1 });
  });

  it("adds Shift+letter pitches to the note just entered without chord mode", () => {
    const h = chordModeHarness();
    h.input.chordLock = false;
    handleNoteEntry("C", false, h.context);
    handleNoteEntry("E", true, h.context);
    handleNoteEntry("G", true, h.context);

    expect(h.chord(0)).toEqual(["C5", "E5", "G5"]);
    expect(h.input.cursorPosition.beatPosition).toBe(1);
  });

  it("uses the selected source timeline's written duration instead of the toolbar duration", () => {
    let score = makeScore();
    score.parts.unshift({
      name: "Source",
      measures: [
        {
          sequences: [
            {
              content: [{ type: "event", duration: { base: "half" }, notes: [{ pitch: { step: "C", octave: 4 } }] }],
            },
          ],
        },
      ],
    });
    score.parts[1]!.measures[0]!.sequences[0] = {
      content: [{ type: "event", duration: { base: "whole" }, rest: {} }],
    };
    const context = {
      getScore: () => score,
      getNoteInput: () => ({
        active: true,
        currentVoice: 1,
        currentDuration: "quarter",
        dotCount: 0,
        currentAccidental: null,
        isRest: false,
        currentGraceType: null,
        lastPitch: null,
        cursorPosition: { measureIndex: 0, beatPosition: 0, partIndex: 1, staffIndex: 0 },
        slurActive: false,
        slurStartEventId: null,
        chordLock: false,
        condensingRouting: null,
        rhythmSource: { partIndex: 0, staffIndex: 0, voice: 1 },
      }),
      getConfig: () => ({ selectedScoreIndex: 0 }),
      updateScore: (next: Score) => {
        score = next;
      },
      setCursor: vi.fn(),
      setLastPitch: vi.fn(),
      setAccidental: vi.fn(),
      setRhythmSource: vi.fn(),
      previewPitch: vi.fn(),
    } as unknown as KeyboardHandlerContext;

    handleNoteEntry("C", false, context);

    expect(score.parts[1]!.measures[0]!.sequences[0]!.content[0]).toMatchObject({
      duration: { base: "half" },
      notes: [{ pitch: { step: "C" } }],
    });
  });

  it.each([
    ["keyboard", (ctx: KeyboardHandlerContext) => handleNoteEntry("C", false, ctx)],
    ["MIDI", (ctx: KeyboardHandlerContext) => handleMidiNoteEntry(60, ctx)],
  ])("skips a source rest and copies a tie across the barline with %s entry", (_, enterNote) => {
    let score = makeScore();
    score.global.measures.push({});
    score.parts[0]!.measures.push({ sequences: [{ content: [] }] });
    score.parts.unshift({
      name: "Source",
      measures: [
        {
          sequences: [
            {
              content: [
                { type: "event", duration: { base: "half" }, rest: {} },
                {
                  type: "event",
                  duration: { base: "half" },
                  notes: [{ id: "source-start", pitch: { step: "G", octave: 4 }, ties: [{ target: "source-end" }] }],
                },
              ],
            },
          ],
        },
        {
          sequences: [
            {
              content: [
                {
                  type: "event",
                  duration: { base: "eighth" },
                  notes: [{ id: "source-end", pitch: { step: "G", octave: 4 } }],
                },
              ],
            },
          ],
        },
      ],
    });
    score.parts[1]!.measures[0]!.sequences[0] = {
      content: [{ type: "event", duration: { base: "whole" }, rest: {} }],
    };
    const setCursor = vi.fn();
    const context = {
      getScore: () => score,
      getNoteInput: () => ({
        active: true,
        currentVoice: 1,
        currentDuration: "quarter",
        dotCount: 0,
        currentAccidental: null,
        isRest: false,
        currentGraceType: null,
        lastPitch: null,
        cursorPosition: { measureIndex: 0, beatPosition: 0, partIndex: 1, staffIndex: 0 },
        slurActive: false,
        slurStartEventId: null,
        chordLock: false,
        condensingRouting: null,
        rhythmSource: { partIndex: 0, staffIndex: 0, voice: 1 },
      }),
      getConfig: () => ({ selectedScoreIndex: 0 }),
      updateScore: (next: Score) => {
        score = next;
      },
      setCursor,
      setLastPitch: vi.fn(),
      setAccidental: vi.fn(),
      setRhythmSource: vi.fn(),
      previewPitch: vi.fn(),
    } as unknown as KeyboardHandlerContext;

    enterNote(context);

    const [bar, nextBar] = score.parts[1]!.measures;
    const [rest, start] = bar!.sequences[0]!.content;
    const end = nextBar!.sequences[0]!.content[0]!;
    expect(rest).toMatchObject({ duration: { base: "half" }, rest: {} });
    expect(end).toMatchObject({
      duration: { base: "eighth" },
      notes: [{ id: expect.any(String), pitch: { step: "C" } }],
    });
    expect(start).toMatchObject({
      duration: { base: "half" },
      notes: [{ pitch: { step: "C" }, ties: [{ target: end.notes![0]!.id }] }],
    });
    expect(end.notes![0]!.id).not.toBe("source-end");
    expect(setCursor).toHaveBeenCalledWith({ measureIndex: 1, beatPosition: 0.5, partIndex: 1, staffIndex: 0 });
  });

  it("follows a compressed tuplet through the last beat and into the next bar", () => {
    let score = makeScore();
    const note = {
      type: "event" as const,
      duration: { base: "quarter" as const },
      notes: [{ pitch: { step: "C" as const, octave: 4 as const } }],
    };
    const inner = { multiple: 3, duration: { base: "quarter" as const } };
    const outer = { multiple: 2, duration: { base: "eighth" as const } };
    score.global.measures.push({});
    score.parts[0]!.measures.push({ sequences: [{ content: [] }] });
    score.parts.unshift({
      name: "Source",
      measures: [
        {
          sequences: [
            {
              content: [
                note,
                note,
                note,
                {
                  type: "tuplet",
                  inner,
                  outer,
                  content: [note, { type: "event", duration: note.duration, rest: {} }, note],
                },
              ],
            },
          ],
        },
        { sequences: [{ content: [note] }] },
      ],
    });
    const input = {
      active: true,
      currentVoice: 1,
      currentDuration: "half",
      dotCount: 0,
      currentAccidental: null,
      isRest: false,
      currentGraceType: null,
      lastPitch: null,
      cursorPosition: { measureIndex: 0, beatPosition: 3, partIndex: 1, staffIndex: 0 },
      slurActive: false,
      slurStartEventId: null,
      chordLock: false,
      condensingRouting: null,
      rhythmSource: { partIndex: 0, staffIndex: 0, voice: 1 },
    };
    const context = {
      getScore: () => score,
      getNoteInput: () => input,
      getConfig: () => ({ selectedScoreIndex: 0 }),
      updateScore: (next: Score) => {
        score = next;
      },
      setCursor: (cursor: typeof input.cursorPosition) => {
        input.cursorPosition = cursor;
      },
      setLastPitch: vi.fn(),
      setAccidental: vi.fn(),
      setRhythmSource: vi.fn(),
      previewPitch: vi.fn(),
    } as unknown as KeyboardHandlerContext;

    handleNoteEntry("C", false, context);
    expect(input.cursorPosition.beatPosition).toBeCloseTo(3 + 1 / 3);
    handleNoteEntry("E", false, context);
    expect(input.cursorPosition).toMatchObject({ measureIndex: 1, beatPosition: 0 });
    handleNoteEntry("F", false, context);

    const [bar, nextBar] = score.parts[1]!.measures;
    expect(bar!.sequences[0]!.content.at(-1)).toMatchObject({
      type: "tuplet",
      inner,
      outer,
      content: [
        { duration: note.duration, notes: [{ pitch: { step: "C" } }] },
        { duration: note.duration, rest: {} },
        { duration: note.duration, notes: [{ pitch: { step: "E" } }] },
      ],
    });
    expect(nextBar!.sequences[0]!.content[0]).toMatchObject({ notes: [{ pitch: { step: "F" } }] });
    expect(context.setRhythmSource).not.toHaveBeenCalled();
  });

  it.each([
    { enabled: false, manualSlur: false },
    { enabled: true, manualSlur: false },
    { enabled: true, manualSlur: true },
  ])(
    "follows markings only when enabled ($enabled), including with manual slur entry ($manualSlur)",
    ({ enabled, manualSlur }) => {
      let score = makeScore();
      score.global.measures.push({});
      score.parts[0]!.measures.push({
        sequences: [{ content: [] }],
        dynamics: [{ id: "destination-dynamic", type: "immediate", position: { fraction: [0, 1] }, value: "ff" }],
      });
      score.parts.unshift({
        name: "Source",
        measures: [
          {
            sequences: [
              {
                content: [
                  {
                    type: "event",
                    id: "source-start",
                    duration: { base: "whole" },
                    notes: [{ pitch: { step: "G", octave: 4 } }],
                    markings: { accent: {}, fingerings: [{ finger: 2 }] },
                    slurs: [{ target: "source-end", lineType: "dashed", shape: { p1: [1, 2] } }],
                  },
                ],
              },
            ],
            dynamics: [{ id: "source-dynamic", type: "immediate", position: { fraction: [0, 1] }, value: "p" }],
          },
          {
            sequences: [
              {
                content: [
                  {
                    type: "event",
                    id: "source-end",
                    duration: { base: "quarter" },
                    notes: [{ pitch: { step: "A", octave: 4 } }],
                  },
                ],
              },
            ],
            dynamics: [{ id: "source-end-dynamic", type: "immediate", position: { fraction: [0, 1] }, value: "f" }],
          },
        ],
      });
      const originalScore = score;
      const input = {
        active: true,
        currentVoice: 1,
        currentDuration: "quarter",
        dotCount: 0,
        currentAccidental: null,
        isRest: false,
        currentGraceType: null,
        lastPitch: null,
        cursorPosition: { measureIndex: 0, beatPosition: 0, partIndex: 1, staffIndex: 0 },
        rhythmSource: { partIndex: 0, staffIndex: 0, voice: 1 },
        rhythmCopyOptions: { articulations: enabled, dynamics: enabled, slurs: enabled },
        slurActive: false,
        slurStartEventId: null as string | null,
      };
      const updateScore = vi.fn((next: Score) => {
        score = next;
      });
      const context = {
        getScore: () => score,
        getNoteInput: () => input,
        getConfig: () => ({ selectedScoreIndex: 0 }),
        updateScore,
        setCursor: (cursor: typeof input.cursorPosition) => {
          input.cursorPosition = cursor;
        },
        setLastPitch: vi.fn(),
        previewPitch: vi.fn(),
        clearSlurStart: () => {
          input.slurStartEventId = null;
        },
      } as unknown as KeyboardHandlerContext;
      const first = () => score.parts[1]!.measures[0]!;
      const second = () => score.parts[1]!.measures[1]!;

      handleNoteEntry("C", false, context);
      const start = first().sequences[0]!.content[0]!;
      expect(start.slurs).toBeUndefined();
      expect(start.markings).toEqual(enabled ? { accent: {} } : undefined);
      if (enabled) {
        expect(first().dynamics).toMatchObject([{ value: "p", position: { fraction: [0, 1] } }]);
        expect(first().dynamics![0]!.id).not.toBe("source-dynamic");
      } else {
        expect(first().dynamics).toBeUndefined();
      }

      if (manualSlur) {
        input.slurActive = true;
        input.slurStartEventId = start.id ?? null;
      }
      handleNoteEntry("D", false, context);
      const end = second().sequences[0]!.content[0]!;
      expect(first().sequences[0]!.content[0]!.slurs).toEqual(
        enabled ? [{ target: end.id, lineType: "dashed" }] : undefined,
      );
      expect(second().dynamics?.map(({ id, value }) => ({ id, value }))).toEqual([
        { id: "destination-dynamic", value: "ff" },
      ]);
      expect(updateScore).toHaveBeenCalledTimes(2);
      expect(updateScore).toHaveBeenLastCalledWith(score, { start: enabled ? 0 : 1, end: 1 });
      expect(start.slurs).toBeUndefined();

      // Undo both writes, then enter only the ending note: an old pending start is not enough.
      score = originalScore;
      input.slurActive = false;
      input.cursorPosition = { measureIndex: 1, beatPosition: 0, partIndex: 1, staffIndex: 0 };
      handleNoteEntry("E", false, context);
      expect(score.parts[1]!.measures[0]!.sequences[0]!.content).toEqual([]);
      expect(score.parts[1]!.measures[1]!.sequences[0]!.content[0]).toMatchObject({
        notes: [{ pitch: { step: "E" } }],
      });
    },
  );
});

describe("voice lanes", () => {
  function laneContext(
    getScore: () => Score,
    setScore: (next: Score) => void,
    currentVoice: number,
    measureIndex: number,
    beatPosition = 0,
  ): KeyboardHandlerContext {
    return {
      getScore,
      getNoteInput: () => ({
        active: true,
        currentVoice,
        currentDuration: "quarter",
        dotCount: 0,
        currentAccidental: null,
        isRest: false,
        currentGraceType: null,
        lastPitch: null,
        cursorPosition: { measureIndex, beatPosition, partIndex: 0, staffIndex: 0 },
        slurActive: false,
        slurStartEventId: null,
        chordLock: false,
        condensingRouting: null,
      }),
      getConfig: () => ({ selectedScoreIndex: 0 }),
      updateScore: setScore,
      setCursor: vi.fn(),
      setLastPitch: vi.fn(),
      setAccidental: vi.fn(),
      setRhythmSource: vi.fn(),
      previewPitch: vi.fn(),
    } as unknown as KeyboardHandlerContext;
  }

  function noteEvents(score: Score, measure: number, sequence: number): number {
    const content = score.parts[0]!.measures[measure]!.sequences[sequence]?.content ?? [];
    return content.filter((item) => item.type === "event" && item.notes?.length).length;
  }

  it("creates a named, hinted Down 1 sequence instead of padding a blank slot", () => {
    let score = makeScore();
    handleNoteEntry(
      "C",
      false,
      laneContext(
        () => score,
        (next) => (score = next),
        2,
        0,
      ),
    );

    const sequences = score.parts[0]!.measures[0]!.sequences;
    expect(sequences).toHaveLength(2);
    expect(sequences[1]).toMatchObject({ voice: "down1", directionHint: "lower" });
    expect(noteEvents(score, 0, 1)).toBe(1);
  });

  it("follows the lane, not the array slot, when a bar stores Down 1 first", () => {
    let score = makeScore();
    score.parts[0]!.measures[0]!.sequences = [
      { voice: "down1", directionHint: "lower", content: [{ type: "event", id: "d", duration: { base: "whole" } }] },
      { voice: "up1", directionHint: "upper", content: [] },
    ];
    handleNoteEntry(
      "E",
      false,
      laneContext(
        () => score,
        (next) => (score = next),
        1,
        0,
      ),
    );

    expect(noteEvents(score, 0, 1)).toBe(1);
    expect(noteEvents(score, 0, 0)).toBe(0);
  });

  it("resolves an imported upper-hinted voice to Up 1 regardless of its slot", () => {
    let score = makeScore();
    score.parts[0]!.measures[0]!.sequences = [
      { voice: "v2", directionHint: "lower", content: [{ type: "event", id: "l", duration: { base: "whole" } }] },
      { voice: "v1", directionHint: "upper", content: [] },
    ];
    handleNoteEntry(
      "G",
      false,
      laneContext(
        () => score,
        (next) => (score = next),
        1,
        0,
      ),
    );

    expect(score.parts[0]!.measures[0]!.sequences).toHaveLength(2);
    expect(noteEvents(score, 0, 1)).toBe(1);
  });
});
