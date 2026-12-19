// @vitest-environment node

import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type { MeasureGeometry } from "@viritura/score-engine";
import {
  condensingMnx,
  deleteNote,
  DURATIONS,
  fits,
  INITIAL_SCORE,
  MEASURES,
  newNote,
  noteEntryStaff,
  notesOnStaff,
  snapStep,
  STEPS_PER_BEAT,
  withDot,
  writeNote,
  type DemoNote,
  type DemoScore,
} from "./condensingScore";
import { measureGrid, stepAtX } from "./scoreCoordinates";

interface MnxEvent {
  readonly type: string;
  readonly id?: string;
  readonly duration?: { readonly base: string; readonly dots?: number };
  readonly rest?: object;
  readonly notes?: readonly {
    readonly pitch: { readonly step: string; readonly octave: number; readonly alter?: number };
    readonly ties?: readonly object[];
    readonly accidentalDisplay?: object;
  }[];
  readonly markings?: object;
  readonly slurs?: readonly object[];
  readonly inner?: object;
  readonly outer?: object;
  readonly content?: readonly MnxEvent[];
}

interface MnxSequence {
  readonly content: readonly MnxEvent[];
  readonly fullMeasure?: object;
}

interface MnxPart {
  readonly id: string;
  readonly measures: readonly { readonly sequences: readonly MnxSequence[] }[];
}

const [HALF, QUARTER, , SIXTEENTH] = DURATIONS;
const DOTTED_HALF = withDot(HALF, true);
const BAR = MEASURES.findIndex(({ number }) => number === 7);
const LAST = MEASURES.length - 1;
const firstBarNote: DemoNote = { measure: BAR, step: 0, pitch: 26, duration: HALF };

function sequenceOf(score: DemoScore, part: number, measure: number): MnxSequence {
  return (condensingMnx(score).parts as readonly MnxPart[])[part]!.measures[measure]!.sequences[0]!;
}

function contentOf(score: DemoScore, part: number, measure: number): readonly MnxEvent[] {
  return sequenceOf(score, part, measure).content;
}

function summarize(event: MnxEvent): object {
  const { type, id, duration, rest, notes, markings, slurs, inner, outer, content } = event;
  return {
    type,
    id,
    duration: duration && { base: duration.base, dots: duration.dots ?? 0 },
    rest: Boolean(rest),
    notes: notes?.map(({ pitch, accidentalDisplay, ties }) => ({ pitch, accidentalDisplay, tied: Boolean(ties) })),
    markings,
    slurs: slurs?.length,
    inner,
    outer,
    content: content?.map(summarize),
  };
}

describe("condensing demo excerpt", () => {
  it("reproduces every bar of the Trevi low-brass fixture for every part", () => {
    const fixture = JSON.parse(
      readFileSync(new URL("../../../../mnx/fixtures/notation/trevi-low-brass.mnx", import.meta.url), "utf8"),
    ) as { parts: readonly MnxPart[] };
    const demo = condensingMnx(INITIAL_SCORE).parts as readonly MnxPart[];

    expect(MEASURES.map(({ number }) => number)).toEqual([0, ...Array.from({ length: 39 }, (_, i) => i + 6)]);
    for (const part of demo) {
      const source = fixture.parts.find(({ id }) => id === part.id)!;
      const normalize = ({ measures }: MnxPart) =>
        measures.map(({ sequences: [sequence] }) => ({
          fullMeasure: Boolean(sequence!.fullMeasure),
          content: sequence!.content.map(summarize),
        }));
      expect(normalize(part)).toEqual(normalize(source));
    }
  });
});

describe("condensing demo editing", () => {
  it("uses physical staff anchors for offbeat notes and permits a half note on beat two in 3/4", () => {
    const condensed: MeasureGeometry = {
      index: BAR,
      partId: "trombone-1",
      staffIndex: 0,
      systemIndex: 0,
      page: 0,
      x: 90,
      y: 0,
      width: 110,
      height: 32,
      contentX: 100,
      totalBeats: 3,
      beatAnchors: [
        [0, 100],
        [1, 136],
        [2, 170],
      ],
    };
    const player: MeasureGeometry = {
      ...condensed,
      staffIndex: 1,
      y: 100,
      beatAnchors: [
        [0, 100],
        [0.75, 120],
        [1, 135],
        [2, 170],
      ],
    };
    const grid = measureGrid([condensed, player], condensed);
    expect(grid[STEPS_PER_BEAT * 0.75]).toBe(120);
    expect(grid[STEPS_PER_BEAT]).toBe(136);
    expect(measureGrid([condensed, player], player)[STEPS_PER_BEAT]).toBe(135);
    expect(stepAtX(grid, 136, HALF)).toBe(STEPS_PER_BEAT);
    expect(stepAtX(grid, 170, HALF)).toBe(STEPS_PER_BEAT);
    expect(snapStep(STEPS_PER_BEAT, HALF, BAR)).toBe(STEPS_PER_BEAT);
  });

  it("writes a condensed edit to both parts and a blue-staff edit to just its part", () => {
    const unison = writeNote(INITIAL_SCORE, 0, firstBarNote);
    const split = writeNote(unison, 2, { ...firstBarNote, pitch: 23 });
    const editedFirst = writeNote(split, 1, { ...firstBarNote, pitch: 27 });
    const pitches = (score: DemoScore) =>
      [0, 1, 2, 3].map((part) => contentOf(score, part, BAR)[0]!.notes![0]!.pitch.step);

    expect(pitches(unison)).toEqual(["A", "A", "G", "G"]);
    expect(pitches(split)).toEqual(["A", "E", "G", "G"]);
    expect(pitches(editedFirst)).toEqual(["B", "E", "G", "G"]);
  });

  it("routes the lower condensed staff to the bass trombone and tuba only", () => {
    const lowNote = newNote(BAR, 0, 15, HALF);
    const both = writeNote(INITIAL_SCORE, noteEntryStaff(3, 0), lowNote);
    const tubaOnly = writeNote(INITIAL_SCORE, noteEntryStaff(3, 2), lowNote);
    const firstPitch = (score: DemoScore, part: number) => contentOf(score, part, BAR)[0]!.notes?.[0]?.pitch;
    expect([0, 1, 2, 3].map((part) => firstPitch(both, part)?.octave)).toEqual([3, 3, 2, 2]);
    expect(firstPitch(tubaOnly, 2)).toEqual({ step: "G", octave: 3, alter: 1 });
    expect(firstPitch(tubaOnly, 3)).toEqual({ step: "D", octave: 2, alter: 1 });
  });

  it("keeps the authored opening octaves together without forcing edited measures to amalgamate", () => {
    const openingModes = (score: DemoScore) =>
      condensingMnx(score)
        .parts[2]!.measures.slice(0, 3)
        .map((measure) => measure._x?.viritura.condensingOverride);
    expect(openingModes(INITIAL_SCORE)).toEqual(["amalgamate", "amalgamate", undefined]);
    const changed = writeNote(INITIAL_SCORE, 5, newNote(1, 0, 16, QUARTER));
    expect(openingModes(changed)).toEqual(["amalgamate", undefined, undefined]);
  });

  it("spells new notes in the key signature in force", () => {
    const sharp = writeNote(INITIAL_SCORE, 1, newNote(BAR, 0, 24, HALF));
    expect(contentOf(sharp, 0, BAR)[0]!.notes![0]!.pitch).toEqual({ step: "F", octave: 3, alter: 1 });
    const flat = writeNote(INITIAL_SCORE, 1, newNote(LAST, 0, 23, QUARTER));
    expect(contentOf(flat, 0, LAST)[0]!.notes![0]!.pitch).toEqual({ step: "E", octave: 3, alter: -1 });
  });

  it("only accepts durations that fit the pickup and the final one-beat bar", () => {
    expect([0, LAST].map((measure) => [fits(QUARTER, measure), fits(HALF, measure)])).toEqual([
      [true, false],
      [true, false],
    ]);
  });

  it.each([
    [1, 2],
    [2, 1],
  ] as const)(
    "routes a condensed-staff solo to trombone %i without redirecting the other blue staff",
    (solo, other) => {
      const before = notesOnStaff(INITIAL_SCORE, other, BAR).map(({ note }) => note);
      const afterSolo = writeNote(INITIAL_SCORE, noteEntryStaff(0, solo), firstBarNote);
      expect(notesOnStaff(afterSolo, solo, BAR).map(({ note }) => note)).toContain(firstBarNote);
      expect(notesOnStaff(afterSolo, other, BAR).map(({ note }) => note)).toEqual(before);

      const otherNote = { ...firstBarNote, pitch: 23 };
      const afterBlueEdit = writeNote(afterSolo, noteEntryStaff(other, solo), otherNote);
      expect(notesOnStaff(afterBlueEdit, solo, BAR).map(({ note }) => note)).toContain(firstBarNote);
      expect(notesOnStaff(afterBlueEdit, other, BAR).map(({ note }) => note)).toContain(otherNote);
    },
  );

  it("replaces overlapping notes without touching another bar or leaving a rhythm gap", () => {
    const withDottedHalf = writeNote(INITIAL_SCORE, 1, { ...firstBarNote, duration: DOTTED_HALF });
    const lastSixteenth = writeNote(withDottedHalf, 1, {
      ...firstBarNote,
      step: snapStep(3 * STEPS_PER_BEAT - 0.1, SIXTEENTH, BAR),
      duration: SIXTEENTH,
    });
    expect(contentOf(lastSixteenth, 0, BAR + 1).map(summarize)).toEqual(
      contentOf(INITIAL_SCORE, 0, BAR + 1).map(summarize),
    );
    expect(contentOf(lastSixteenth, 0, BAR).map((event) => [event.duration!.base, Boolean(event.notes)])).toEqual([
      ["quarter", false],
      ["quarter", false],
      ["eighth", false],
      ["16th", false],
      ["16th", true],
    ]);
  });

  it("writes immediately after a dotted 16th and fills the remaining 32nd-note gap", () => {
    const dotted = withDot(SIXTEENTH, true);
    const score = writeNote({ ...INITIAL_SCORE, trombone1: [] }, 1, newNote(BAR, 0, 26, dotted));
    const next = newNote(BAR, snapStep(dotted.steps, SIXTEENTH, BAR), 27, SIXTEENTH);
    const updated = writeNote(score, 1, next);
    expect(contentOf(updated, 0, BAR).map(({ duration, rest }) => [duration, Boolean(rest)])).toEqual([
      [{ base: "16th", dots: 1 }, false],
      [{ base: "16th" }, false],
      [{ base: "32nd" }, true],
      [{ base: "16th" }, true],
      [{ base: "quarter" }, true],
      [{ base: "quarter" }, true],
    ]);
  });

  it("drops a tie when its continuation is replaced", () => {
    const tied = BAR + 3;
    expect(contentOf(INITIAL_SCORE, 0, tied)[1]!.notes![0]!.ties).toHaveLength(1);
    const score = writeNote(INITIAL_SCORE, 1, { measure: tied, step: STEPS_PER_BEAT, pitch: 26, duration: HALF });
    expect(contentOf(score, 0, tied)[1]!.notes![0]!.ties).toBeUndefined();
  });

  it("keeps a triplet whole when one of its notes is deleted, and drops it when it is overwritten", () => {
    const measure = MEASURES.findIndex(({ number }) => number === 31);
    const tupletNotes = () => notesOnStaff(INITIAL_SCORE, 1, measure).filter(({ note }) => note.tuplet);
    const [first] = tupletNotes();
    const deleted = deleteNote(INITIAL_SCORE, first!);
    const tuplet = contentOf(deleted, 0, measure).find(({ type }) => type === "tuplet")!;
    expect(tuplet.content!.map(({ rest }) => Boolean(rest))).toEqual([true, false, false]);

    const overwritten = writeNote(
      INITIAL_SCORE,
      1,
      newNote(measure, first!.note.step + STEPS_PER_BEAT / 2, 26, SIXTEENTH),
    );
    expect(contentOf(overwritten, 0, measure).some(({ type }) => type === "tuplet")).toBe(false);
    expect(contentOf(overwritten, 0, measure).map(({ duration }) => duration!.base)).toEqual([
      "eighth",
      "eighth",
      "eighth",
      "16th",
      "16th",
      "eighth",
      "eighth",
    ]);
  });

  it("deletes a condensed unison from both parts and leaves a full-bar rest", () => {
    const score = writeNote(INITIAL_SCORE, 0, { ...firstBarNote, duration: DOTTED_HALF });
    const collapsed = notesOnStaff(score, 0, BAR);
    expect(collapsed).toHaveLength(1);
    const updated = deleteNote(score, collapsed[0]!);
    for (const part of [0, 1]) expect(sequenceOf(updated, part, BAR)).toEqual({ content: [], fullMeasure: {} });
  });

  it.each([
    { ...firstBarNote, pitch: 23 },
    { ...firstBarNote, duration: QUARTER },
  ])("deletes a split condensed note without deleting the other player's note", (other) => {
    const empty: DemoScore = { trombone1: [], trombone2: [], bassTrombone: [], tuba: [] };
    const score = writeNote(writeNote(empty, 1, firstBarNote), 2, other);
    const split = notesOnStaff(score, 0, BAR);
    expect(split).toHaveLength(2);
    const updated = deleteNote(
      score,
      split.find(({ note }) => note === firstBarNote)!,
    );
    expect(notesOnStaff(updated, 0, BAR).map(({ note, parts }) => [note, parts])).toEqual([[other, ["trombone2"]]]);
  });

  it("deletes from a blue staff without changing the matching note in the other player", () => {
    const score = writeNote(INITIAL_SCORE, 0, { ...firstBarNote, duration: DOTTED_HALF });
    const [selection] = notesOnStaff(score, 2, BAR);
    const updated = deleteNote(score, selection!);
    expect(notesOnStaff(updated, 2, BAR)).toEqual([]);
    expect(notesOnStaff(updated, 0, BAR).map(({ parts }) => parts)).toEqual([["trombone1"]]);
  });
});
