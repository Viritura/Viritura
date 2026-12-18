import { afterEach, describe, it, expect, vi } from "vitest";
import type { Duration, Score } from "@viritura/core";
import { isRest } from "@viritura/core";
import type { DisplayList } from "@viritura/renderer";
import { addNoteAtClick } from "../noteInputClickHandler";
import {
  resetNoteInputStore,
  toggleNoteInputMode,
  useNoteInputStore,
  type NoteInputState,
} from "../../../store/noteInputStore";
import type { NoteInputClickInfo } from "../../InputCursor";
import { sequenceContentBeats } from "../../../commands/noteCommands";
import { buildNavigationIndex } from "../../../navigation/NavigationIndex";
import { resolveEventLocation } from "../../../score/ElementPath";

/**
 * Regression: clicking a note onto a lower staff in a multi-part score used to
 * compute the staff number from the SYSTEM-GLOBAL visual staff index. Sequence
 * `staff` properties are part-local (always 1 for a single-staff part), so the
 * grand-staff sequence lookup matched nothing and the note was written to a
 * phantom new voice instead of replacing the measure's rest. Keyboard entry was
 * unaffected. See Rhapsody-in-Blue note-entry bug.
 */

/** A two-part score; each single-staff part carries `staff: 1` on its one
 *  sequence containing a single full-measure (whole) rest in 4/4. */
function makeTwoPartScore(): Score {
  const wholeRest = () => ({ type: "event" as const, duration: { base: "whole" as const }, rest: {} });
  const part = (id: string, name: string) => ({
    id,
    name,
    measures: [{ sequences: [{ staff: 1, content: [wholeRest()] }] }],
  });
  return {
    mnx: { version: 1 },
    global: { measures: [{ time: { count: 4, unit: 4 } }] },
    parts: [part("p0", "Violin I"), part("p1", "Violin II")],
  } as unknown as Score;
}

function makeTwoMeasureScore(): Score {
  const wholeRest = () => ({ type: "event" as const, duration: { base: "whole" as const }, rest: {} });
  const part = (id: string, name: string) => ({
    id,
    name,
    measures: [
      { sequences: [{ staff: 1, content: [wholeRest()] }] },
      { sequences: [{ staff: 1, content: [wholeRest()] }] },
    ],
  });
  return {
    mnx: { version: 1 },
    global: { measures: [{ time: { count: 4, unit: 4 } }, {}] },
    parts: [part("p0", "Violin I"), part("p1", "Violin II")],
  } as unknown as Score;
}

/** measureBounds mapping part 0 to global staff 0 (y=0) and part 1 to global
 *  staff 1 (y=100) — mirrors a full-score layout where staffIndex is global. */
function makeDisplayList(): DisplayList {
  return {
    measureBounds: [
      { index: 0, partIndex: 0, staffIndex: 0, systemIndex: 0, y: 0, x: 0, width: 200, height: 40 },
      { index: 0, partIndex: 1, staffIndex: 1, systemIndex: 0, y: 100, x: 0, width: 200, height: 40 },
    ],
  } as unknown as DisplayList;
}

function makeNoteInputState(): NoteInputState {
  return {
    active: true,
    currentVoice: 1,
    currentDuration: "whole",
    dotCount: 0,
    isRest: false,
    currentAccidental: null,
    tieActive: false,
    slurActive: false,
  } as unknown as NoteInputState;
}

/** Click on the SECOND visual staff (global index 1 = Violin II). */
function makeClickInfo(): NoteInputClickInfo {
  return {
    scoreX: 10,
    scoreY: 100,
    staffPosition: 0,
    staff: { x: 0, xEnd: 200, y: 100, spatium: 10, height: 40, index: 1 },
    shiftKey: false,
    altKey: false,
  } as unknown as NoteInputClickInfo;
}

function runClick(
  score: Score,
  noteInputState = makeNoteInputState(),
  setAccidental = vi.fn(),
  info = makeClickInfo(),
  setLastPitch = vi.fn(),
  previewNote = vi.fn(),
): Score {
  let captured: Score = score;
  addNoteAtClick({
    info,
    score,
    noteInputState,
    spatialIndex: null,
    displayList: makeDisplayList(),
    selectedScoreIndex: 0,
    updateScore: (s: Score) => {
      captured = s;
    },
    setCursor: vi.fn(),
    setLastPitch,
    setAccidental,
    setSlurStart: vi.fn(),
    clearSlurStart: vi.fn(),
    toggleSlur: vi.fn(),
    playbackActions: { previewNote },
  });
  return captured;
}

afterEach(() => resetNoteInputStore());

describe("addNoteAtClick — staff/voice resolution on lower staves", () => {
  it("skips a dotted source rest and copies the following tie and its markings across the barline", () => {
    const score = makeTwoMeasureScore();
    const duration = { base: "half", dots: 1 } as const;
    score.parts[0]!.measures[0]!.sequences[0]!.content = [
      { type: "event", duration, rest: {} },
      {
        type: "event",
        duration: { base: "quarter" },
        notes: [{ pitch: { step: "C", octave: 4 }, ties: [{ target: "source-end" }] }],
      },
    ];
    score.parts[0]!.measures[1]!.sequences[0]!.content = [
      {
        type: "event",
        duration: { base: "half" },
        notes: [{ id: "source-end", pitch: { step: "C", octave: 4 } }],
        markings: { tenuto: {} },
      },
    ];
    const result = runClick(score, {
      ...makeNoteInputState(),
      rhythmSource: { partIndex: 0, staffIndex: 0, voice: 1 },
      rhythmCopyOptions: { articulations: true, dynamics: false, slurs: false },
    });
    const content = result.parts[1]!.measures[0]!.sequences[0]!.content;
    const rests = content.slice(0, -1);
    expect(rests.every((item) => item.type === "event" && isRest(item))).toBe(true);
    expect(rests.reduce((beats, item) => beats + sequenceContentBeats(item), 0)).toBe(3);
    const end = result.parts[1]!.measures[1]!.sequences[0]!.content[0]!;
    expect(end).toMatchObject({
      duration: { base: "half" },
      notes: [{ id: expect.any(String) }],
      markings: { tenuto: {} },
    });
    expect(content.at(-1)).toMatchObject({
      duration: { base: "quarter" },
      notes: [{ pitch: end.notes![0]!.pitch, ties: [{ target: end.notes![0]!.id }] }],
    });
  });

  it("copies only enabled markings when clicking in a new note", () => {
    const score = makeTwoPartScore();
    const source = score.parts[0]!.measures[0]!;
    source.sequences[0]!.content = [
      {
        type: "event",
        duration: { base: "quarter" },
        notes: [{ pitch: { step: "C", octave: 4 } }],
        markings: { accent: {} },
      },
    ];
    source.dynamics = [{ id: "source-dynamic", type: "immediate", position: { fraction: [0, 1] }, value: "mf" }];
    const result = runClick(score, {
      ...makeNoteInputState(),
      rhythmSource: { partIndex: 0, staffIndex: 0, voice: 1 },
      rhythmCopyOptions: { articulations: false, dynamics: true, slurs: false },
    });
    const written = result.parts[1]!.measures[0]!;
    expect(written.dynamics).toMatchObject([{ value: "mf", position: { fraction: [0, 1] } }]);
    expect(written.sequences[0]!.content[0]!.markings).toBeUndefined();
  });

  it("writes an l.v. tie on a drum hit when tie entry has no target", () => {
    const score = makeTwoPartScore();
    score.parts[1]!.kit = { crash: { staffPosition: 4 } };
    const result = runClick(score, { ...makeNoteInputState(), tieActive: true });
    const hit = result.parts[1]!.measures[0]!.sequences[0]!.content[0]!;
    if (hit.type !== "event") throw new Error("Expected drum hit");
    expect(hit.kitNotes?.[0]).toMatchObject({ kitComponent: "crash", ties: [{ lv: true }], id: expect.any(String) });
  });

  it("writes an LV tie immediately when tie entry has no target", () => {
    const score = makeTwoPartScore();
    const result = runClick(score, { ...makeNoteInputState(), tieActive: true });
    expect(result.parts[1]!.measures[0]!.sequences[0]!.content[0]!.notes![0]!.ties).toEqual([{ lv: true }]);
    expect(score.parts[1]!.measures[0]!.sequences[0]!.content[0]!.notes).toBeUndefined();
  });

  it.each(["F", "G"] as const)("resolves tie entry on the inserted note before an existing %s", (step) => {
    const score = makeTwoPartScore();
    score.parts[1]!.measures[0]!.sequences[0]!.content = [
      { type: "event", duration: { base: "quarter" }, rest: {} },
      {
        type: "event",
        id: "following",
        duration: { base: "half", dots: 1 },
        notes: [{ id: "following-note", pitch: { step, octave: 5 } }],
      },
    ];
    const result = runClick(score, { ...makeNoteInputState(), currentDuration: "quarter", tieActive: true });
    const content = result.parts[1]!.measures[0]!.sequences[0]!.content;
    expect(content[0]!.notes![0]!.ties).toEqual(step === "F" ? [{ target: "following-note" }] : [{ lv: true }]);
    expect(content[1]!.notes![0]!.ties).toBeUndefined();
  });

  it("resolves tie entry inside a tuplet without touching its final note", () => {
    const score = makeTwoPartScore();
    score.parts[1]!.measures[0]!.sequences[0]!.content = [
      {
        type: "tuplet",
        inner: { duration: { base: "quarter" }, multiple: 3 },
        outer: { duration: { base: "quarter" }, multiple: 2 },
        content: [
          { type: "event", duration: { base: "quarter" }, rest: {} },
          {
            type: "event",
            duration: { base: "quarter" },
            notes: [{ id: "tuplet-target", pitch: { step: "F", octave: 5 } }],
          },
          {
            type: "event",
            duration: { base: "quarter" },
            notes: [{ id: "tuplet-last", pitch: { step: "G", octave: 5 } }],
          },
        ],
      },
      { type: "event", duration: { base: "half" }, rest: {} },
    ];
    const result = runClick(score, { ...makeNoteInputState(), currentDuration: "quarter", tieActive: true });
    const tuplet = result.parts[1]!.measures[0]!.sequences[0]!.content[0]!;
    expect(tuplet.type).toBe("tuplet");
    if (tuplet.type !== "tuplet") throw new Error("Expected a tuplet");
    expect(tuplet.content[0]!.notes![0]!.ties).toEqual([{ target: "tuplet-target" }]);
    expect(tuplet.content[2]!.notes![0]!.ties).toBeUndefined();
  });

  it("clicks the active clarinet's written F-sharp and previews stored concert E without re-transposing", () => {
    const score = makeTwoPartScore();
    score.scores = [{ useWritten: true }];
    score.parts[1]!.transposition = { interval: { halfSteps: -12, staffDistance: -7 } };
    score.parts[1]!.measures[0]!.instrumentChanges = [
      {
        transposition: { interval: { halfSteps: 2, staffDistance: 1 } },
      },
    ];
    const previewNote = vi.fn();
    const setLastPitch = vi.fn();
    // The top line of the treble staff is written F5.
    const info = makeClickInfo();
    const result = runClick(score, makeNoteInputState(), vi.fn(), info, setLastPitch, previewNote);
    expect(result.parts[1]!.measures[0]!.sequences[0]!.content[0]!.notes![0]!.pitch).toMatchObject({
      step: "E",
      octave: 5,
    });
    expect(setLastPitch).toHaveBeenCalledWith({ step: "F", octave: 5, alter: 1 });
    expect(previewNote).toHaveBeenCalledExactlyOnceWith(76, 1, 80, 400, undefined, {
      measureIndex: 0,
      fraction: [0, 1],
    });
  });
  it.each<Duration>([{ base: "quarter" }, { base: "half", dots: 1 }])(
    "inserts a pitched note with the selected rest's rhythm: %j",
    (duration) => {
      resetNoteInputStore();
      const score = makeTwoPartScore();
      score.parts[1]!.measures[0]!.sequences[0]!.content = [
        { type: "event", id: "selected-rest", duration, rest: {} },
        {
          type: "event",
          duration: duration.base === "quarter" ? { base: "half", dots: 1 } : { base: "quarter" },
          rest: {},
        },
      ];
      const original = structuredClone(score);
      toggleNoteInputMode({
        score,
        selection: { kind: "single", elementId: "p1/m0/s0/selected-rest", elementType: "rest" },
      });
      expect(useNoteInputStore.getState().isRest).toBe(false);
      expect(score).toEqual(original);

      const result = runClick(score, useNoteInputStore.getState());
      const inserted = result.parts[1]!.measures[0]!.sequences[0]!.content[0]!;
      expect(inserted.duration).toEqual(duration);
      expect(inserted.notes).toHaveLength(1);
      expect(isRest(inserted)).toBe(false);
      expect(score).toEqual(original);
    },
  );

  it("keeps the chosen rhythm when clicking a rest during active input", () => {
    const result = runClick(makeTwoPartScore(), {
      ...makeNoteInputState(),
      currentDuration: "quarter",
      dotCount: 1,
    });
    const inserted = result.parts[1]!.measures[0]!.sequences[0]!.content[0]!;
    expect(inserted.duration).toEqual({ base: "quarter", dots: 1 });
    expect(inserted.notes).toHaveLength(1);
    expect(isRest(inserted)).toBe(false);
  });

  it("materializes a complete selectable 5/2 bar when clicking a quarter note at its start", () => {
    const score: Score = {
      mnx: { version: 1 },
      global: { measures: [{ time: { count: 5, unit: 2 } }] },
      parts: [
        {
          id: "part-1",
          name: "Piano",
          measures: [
            {
              sequences: [{ content: [], fullMeasure: { visualDuration: { base: "whole" } } }],
            },
          ],
        },
      ],
    };
    let result = score;
    addNoteAtClick({
      info: {
        scoreX: 10,
        scoreY: 0,
        staffPosition: 0,
        staff: { x: 0, xEnd: 200, y: 0, spatium: 10, height: 40, index: 0 },
        shiftKey: false,
        altKey: false,
      } as NoteInputClickInfo,
      score,
      noteInputState: { ...makeNoteInputState(), currentDuration: "quarter" },
      spatialIndex: null,
      displayList: {
        measureBounds: [{ index: 0, partIndex: 0, staffIndex: 0, systemIndex: 0, y: 0, x: 0, width: 200, height: 40 }],
      } as unknown as DisplayList,
      selectedScoreIndex: 0,
      updateScore: (next) => {
        result = next;
      },
      setCursor: vi.fn(),
      setLastPitch: vi.fn(),
      setAccidental: vi.fn(),
      setSlurStart: vi.fn(),
      clearSlurStart: vi.fn(),
      toggleSlur: vi.fn(),
      playbackActions: { previewNote: vi.fn() } as never,
    });

    const content = result.parts[0]!.measures[0]!.sequences[0]!.content;
    const inserted = content[0]!;
    expect(content.reduce((beats, item) => beats + sequenceContentBeats(item), 0)).toBe(10);
    expect(inserted.notes).toHaveLength(1);
    expect(inserted.id).toBeTruthy();
    expect(content.slice(1).every((item) => isRest(item))).toBe(true);

    const elementId = `p0/m0/s0/${inserted.id}`;
    expect(resolveEventLocation(elementId, result)).toMatchObject({ measureIndex: 0, eventIndex: 0 });
    expect(buildNavigationIndex(result).entries.some((entry) => entry.elementId === elementId)).toBe(true);
  });

  it("replaces the rest in voice 1 instead of creating a phantom voice", () => {
    const result = runClick(makeTwoPartScore());

    const seqs = result.parts[1]!.measures[0]!.sequences;
    // No phantom second sequence/voice was created.
    expect(seqs.length).toBe(1);

    const content = seqs[0]!.content;
    expect(content.length).toBe(1);
    // The full-measure rest is now a note, not a rest.
    expect(isRest(content[0]!)).toBe(false);
    expect(content[0]!.type).toBe("event");
    expect((content[0] as { notes?: unknown[] }).notes?.length).toBeGreaterThan(0);
  });

  it("leaves the untouched part's rest intact", () => {
    const result = runClick(makeTwoPartScore());
    const firstPartContent = result.parts[0]!.measures[0]!.sequences[0]!.content;
    expect(firstPartContent.length).toBe(1);
    expect(isRest(firstPartContent[0]!)).toBe(true);
  });

  it("structurally shares untouched parts and measures while preserving the original score", () => {
    const score = makeTwoMeasureScore();
    const result = runClick(score);

    expect(result).not.toBe(score);
    expect(result.parts[0]).toBe(score.parts[0]);
    expect(result.parts[1]).not.toBe(score.parts[1]);
    expect(result.parts[1]!.measures[0]).not.toBe(score.parts[1]!.measures[0]);
    expect(result.parts[1]!.measures[1]).toBe(score.parts[1]!.measures[1]);
    expect(isRest(score.parts[1]!.measures[0]!.sequences[0]!.content[0]!)).toBe(true);
    expect(isRest(result.parts[1]!.measures[0]!.sequences[0]!.content[0]!)).toBe(false);
  });

  it("keeps rest, grace and chord click branches immutable", () => {
    const makeNoteScore = (): Score => {
      const score = makeTwoPartScore();
      score.parts[1]!.measures[0]!.sequences[0]!.content = [
        {
          type: "event",
          duration: { base: "whole" },
          notes: [{ pitch: { step: "C", octave: 4 } }],
        },
      ];
      return score;
    };

    const restScore = makeNoteScore();
    const restResult = runClick(restScore, { ...makeNoteInputState(), isRest: true });
    expect(isRest(restResult.parts[1]!.measures[0]!.sequences[0]!.content[0]!)).toBe(true);
    expect(isRest(restScore.parts[1]!.measures[0]!.sequences[0]!.content[0]!)).toBe(false);

    const graceScore = makeNoteScore();
    const graceResult = runClick(graceScore, { ...makeNoteInputState(), currentGraceType: "grace" } as NoteInputState);
    expect(graceResult.parts[1]!.measures[0]!.sequences[0]!.content[0]!.type).toBe("grace");
    expect(graceScore.parts[1]!.measures[0]!.sequences[0]!.content[0]!.type).toBe("event");

    const chordScore = makeNoteScore();
    const chordResult = runClick(chordScore, makeNoteInputState(), vi.fn(), { ...makeClickInfo(), shiftKey: true });
    expect(chordResult.parts[1]!.measures[0]!.sequences[0]!.content[0]!.notes).toHaveLength(2);
    expect(chordScore.parts[1]!.measures[0]!.sequences[0]!.content[0]!.notes).toHaveLength(1);
  });

  it("clears an explicit accidental after inserting a note", () => {
    const setAccidental = vi.fn();
    runClick(makeTwoPartScore(), { ...makeNoteInputState(), currentAccidental: "sharp" }, setAccidental);

    expect(setAccidental).toHaveBeenCalledWith(null);
  });

  it("updates octave memory after Shift+Click chord entry", () => {
    const score = makeTwoPartScore();
    score.parts[1]!.measures[0]!.sequences[0]!.content = [
      {
        type: "event",
        duration: { base: "whole" },
        notes: [{ pitch: { step: "C", octave: 4 } }],
      },
    ];
    const setLastPitch = vi.fn();
    runClick(score, makeNoteInputState(), vi.fn(), { ...makeClickInfo(), shiftKey: true }, setLastPitch);

    expect(setLastPitch).toHaveBeenCalledOnce();
    expect(setLastPitch).toHaveBeenCalledWith({ step: "F", octave: 5 });
  });
});
