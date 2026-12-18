// @vitest-environment node

import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  condensingMnx,
  deleteNote,
  DURATIONS,
  FIRST_BAR_NUMBER,
  INITIAL_SCORE,
  noteEntryStaff,
  notesOnStaff,
  snapStep,
  writeNote,
  type DemoNote,
  type DemoScore,
} from "./condensingScore";

interface FixtureEvent {
  readonly type: string;
  readonly duration?: { readonly base: string; readonly dots?: number };
  readonly rest?: object;
  readonly notes?: readonly {
    readonly id?: string;
    readonly pitch: { readonly step: string; readonly octave: number; readonly alter?: number };
    readonly ties?: readonly { readonly target: string }[];
  }[];
}

interface FixturePart {
  readonly id: string;
  readonly measures: readonly { readonly sequences: readonly { readonly content: readonly FixtureEvent[] }[] }[];
}

const [HALF, QUARTER, SIXTEENTH] = [DURATIONS[1]!, DURATIONS[2]!, DURATIONS[4]!];
const lastBar = 3;
const firstBarNote: DemoNote = { measure: 0, step: 0, pitch: 26, duration: HALF };

function contentOf(score: DemoScore, part: number, measure: number) {
  return condensingMnx(score).parts[part]!.measures[measure]!.sequences[0]!.content;
}

function summarize(events: readonly FixtureEvent[], windowIds: ReadonlySet<string>) {
  return events.map(({ duration, rest, notes }) => ({
    duration: { base: duration?.base, dots: duration?.dots ?? 0 },
    rest: Boolean(rest),
    notes: notes?.map(({ pitch, ties }) => ({
      ...pitch,
      tied: ties?.some(({ target }) => windowIds.has(target)) ?? false,
    })),
  }));
}

describe("condensing demo excerpt", () => {
  it("matches bars 7-10 of the Trevi low-brass fixture for every part", () => {
    const fixture = JSON.parse(
      readFileSync(new URL("../../../../mnx/fixtures/notation/trevi-low-brass.mnx", import.meta.url), "utf8"),
    ) as { global: { measures: readonly { number?: number }[] }; parts: readonly FixturePart[] };
    const start = fixture.global.measures.findIndex(({ number }) => number === FIRST_BAR_NUMBER);
    const demo = condensingMnx(INITIAL_SCORE);

    demo.parts.forEach((part, index) => {
      const source = fixture.parts.find(({ id }) => id === part.id)!;
      const sourceBars = source.measures.slice(start, start + part.measures.length).map((m) => m.sequences[0]!.content);
      const sourceIds = new Set(sourceBars.flat().flatMap((event) => event.notes?.flatMap(({ id }) => id ?? []) ?? []));
      const demoIds = new Set(
        demo.parts[index]!.measures.flatMap((m) =>
          m.sequences[0]!.content.flatMap((e) => e.notes?.map(({ id }) => id) ?? []),
        ),
      );
      expect(part.measures.map((m) => summarize(m.sequences[0]!.content, demoIds))).toEqual(
        sourceBars.map((bar) => summarize(bar, sourceIds)),
      );
    });
  });
});

describe("condensing demo editing", () => {
  it("writes a condensed edit to both parts and a blue-staff edit to just its part", () => {
    const unison = writeNote(INITIAL_SCORE, 0, firstBarNote);
    const split = writeNote(unison, 2, { ...firstBarNote, pitch: 23 });
    const editedFirst = writeNote(split, 1, { ...firstBarNote, pitch: 27 });
    const pitches = (score: DemoScore) =>
      [0, 1, 2, 3].map((part) => contentOf(score, part, 0)[0]!.notes![0]!.pitch.step);

    expect(pitches(unison)).toEqual(["A", "A", "G", "G"]);
    expect(pitches(split)).toEqual(["A", "E", "G", "G"]);
    expect(pitches(editedFirst)).toEqual(["B", "E", "G", "G"]);
  });

  it("routes the lower condensed staff to the bass trombone and tuba only", () => {
    const lowNote: DemoNote = { measure: 0, step: 0, pitch: 15, duration: HALF };
    const both = writeNote(INITIAL_SCORE, noteEntryStaff(3, 0), lowNote);
    const tubaOnly = writeNote(INITIAL_SCORE, noteEntryStaff(3, 2), lowNote);
    const firstPitch = (score: DemoScore, part: number) => contentOf(score, part, 0)[0]!.notes?.[0]?.pitch;
    expect([0, 1, 2, 3].map((part) => firstPitch(both, part)?.octave)).toEqual([3, 3, 2, 2]);
    expect(firstPitch(tubaOnly, 2)).toEqual({ step: "G", octave: 3, alter: 1 });
    expect(firstPitch(tubaOnly, 3)).toEqual({ step: "D", octave: 2, alter: 1 });
  });

  it("spells key-signature sharps in E major", () => {
    const score = writeNote(INITIAL_SCORE, 1, { ...firstBarNote, pitch: 24 });
    expect(contentOf(score, 0, 0)[0]!.notes![0]!.pitch).toEqual({ step: "F", octave: 3, alter: 1 });
  });

  it.each([
    [1, 2],
    [2, 1],
  ] as const)(
    "routes a condensed-staff solo to trombone %i without redirecting the other blue staff",
    (solo, other) => {
      const before = notesOnStaff(INITIAL_SCORE, other, 0).map(({ note }) => note);
      const afterSolo = writeNote(INITIAL_SCORE, noteEntryStaff(0, solo), firstBarNote);
      expect(notesOnStaff(afterSolo, solo, 0).map(({ note }) => note)).toContain(firstBarNote);
      expect(notesOnStaff(afterSolo, other, 0).map(({ note }) => note)).toEqual(before);

      const otherNote = { ...firstBarNote, pitch: 23 };
      const afterBlueEdit = writeNote(afterSolo, noteEntryStaff(other, solo), otherNote);
      expect(notesOnStaff(afterBlueEdit, solo, 0).map(({ note }) => note)).toContain(firstBarNote);
      expect(notesOnStaff(afterBlueEdit, other, 0).map(({ note }) => note)).toContain(otherNote);
    },
  );

  it("replaces overlapping notes without touching another bar or leaving a rhythm gap", () => {
    const withDottedHalf = writeNote(INITIAL_SCORE, 1, { ...firstBarNote, duration: DURATIONS[0]! });
    const lastSixteenth = writeNote(withDottedHalf, 1, {
      ...firstBarNote,
      step: snapStep(11.9, SIXTEENTH),
      duration: SIXTEENTH,
    });
    expect(contentOf(lastSixteenth, 0, 1).filter((event) => event.notes)).toHaveLength(1);
    expect(contentOf(lastSixteenth, 0, 0).map((event) => [event.duration.base, Boolean(event.notes)])).toEqual([
      ["quarter", false],
      ["quarter", false],
      ["eighth", false],
      ["16th", false],
      ["16th", true],
    ]);
  });

  it("drops a tie when its continuation is replaced", () => {
    expect(contentOf(INITIAL_SCORE, 0, lastBar)[1]!.notes![0]!.ties).toHaveLength(1);
    const score = writeNote(INITIAL_SCORE, 1, { measure: lastBar, step: 4, pitch: 26, duration: HALF });
    expect(contentOf(score, 0, lastBar)[1]!.notes![0]!.ties).toBeUndefined();
  });

  it("deletes a condensed unison from both parts and fills the bar with rests", () => {
    const score = writeNote(INITIAL_SCORE, 0, { ...firstBarNote, duration: DURATIONS[0]! });
    const collapsed = notesOnStaff(score, 0, 0);
    expect(collapsed).toHaveLength(1);
    const updated = deleteNote(score, collapsed[0]!);
    for (const part of [0, 1]) {
      expect(contentOf(updated, part, 0)).toEqual([{ type: "event", duration: { base: "half", dots: 1 }, rest: {} }]);
    }
  });

  it.each([
    { ...firstBarNote, pitch: 23 },
    { ...firstBarNote, duration: QUARTER },
  ])("deletes a split condensed note without deleting the other player's note", (other) => {
    const empty: DemoScore = { trombone1: [], trombone2: [], bassTrombone: [], tuba: [] };
    const score = writeNote(writeNote(empty, 1, firstBarNote), 2, other);
    const split = notesOnStaff(score, 0, 0);
    expect(split).toHaveLength(2);
    const updated = deleteNote(
      score,
      split.find(({ note }) => note === firstBarNote)!,
    );
    expect(notesOnStaff(updated, 0, 0).map(({ note, parts }) => [note, parts])).toEqual([[other, ["trombone2"]]]);
  });

  it("deletes from a blue staff without changing the matching note in the other player", () => {
    const score = writeNote(INITIAL_SCORE, 0, { ...firstBarNote, duration: DURATIONS[0]! });
    const [selection] = notesOnStaff(score, 2, 0);
    const updated = deleteNote(score, selection!);
    expect(notesOnStaff(updated, 2, 0)).toEqual([]);
    expect(notesOnStaff(updated, 0, 0).map(({ parts }) => parts)).toEqual([["trombone1"]]);
  });
});
