import { describe, expect, it } from "vitest";
import {
  condensingMnx,
  deleteNote,
  DURATIONS,
  INITIAL_SCORE,
  noteEntryStaff,
  notesOnStaff,
  snapStep,
  writeNote,
  type DemoNote,
} from "./condensingScore";

describe("condensing demo editing", () => {
  const secondBarNote: DemoNote = { measure: 1, step: 0, pitch: 32, duration: DURATIONS[1] };

  it("writes a condensed edit to both parts and a blue-staff edit to just its part", () => {
    const unison = writeNote(INITIAL_SCORE, 0, secondBarNote);
    const split = writeNote(unison, 2, { ...secondBarNote, pitch: 35 });
    const editedFirst = writeNote(split, 1, { ...secondBarNote, pitch: 34 });
    const pitches = (score: typeof INITIAL_SCORE) =>
      condensingMnx(score).parts.map((part) => part.measures[1]!.sequences[0]!.content[0]!.notes![0]!.pitch.step);

    expect(pitches(unison)).toEqual(["G", "G"]);
    expect(pitches(split)).toEqual(["G", "C"]);
    expect(pitches(editedFirst)).toEqual(["B", "C"]);
  });

  it.each([
    [1, 2],
    [2, 1],
  ] as const)("routes a top-staff solo to flute %i without redirecting the other blue staff", (solo, other) => {
    const afterSolo = writeNote(INITIAL_SCORE, noteEntryStaff(0, solo), secondBarNote);
    expect(notesOnStaff(afterSolo, solo, 1).map(({ note }) => note)).toEqual([secondBarNote]);
    expect(notesOnStaff(afterSolo, other, 1)).toEqual([]);

    const otherNote = { ...secondBarNote, pitch: 35 };
    const afterBlueEdit = writeNote(afterSolo, noteEntryStaff(other, solo), otherNote);
    expect(notesOnStaff(afterBlueEdit, solo, 1).map(({ note }) => note)).toEqual([secondBarNote]);
    expect(notesOnStaff(afterBlueEdit, other, 1).map(({ note }) => note)).toEqual([otherNote]);
  });

  it("replaces overlapping notes without touching another bar or leaving a rhythm gap", () => {
    const withWhole = writeNote(INITIAL_SCORE, 1, { ...secondBarNote, duration: DURATIONS[0] });
    const lastSixteenth = writeNote(withWhole, 1, {
      ...secondBarNote,
      step: snapStep(15.9, DURATIONS[4]),
      duration: DURATIONS[4],
    });
    const [opening, closing] = condensingMnx(lastSixteenth).parts[0]!.measures;
    expect(opening!.sequences[0]!.content.filter((event) => event.notes)).toHaveLength(4);
    expect(closing!.sequences[0]!.content.map((event) => [event.duration.base, Boolean(event.notes)])).toEqual([
      ["half", false],
      ["quarter", false],
      ["eighth", false],
      ["16th", false],
      ["16th", true],
    ]);
  });

  it("deletes a condensed unison from both parts and fills the bar with rests", () => {
    const score = writeNote(INITIAL_SCORE, 0, secondBarNote);
    const collapsed = notesOnStaff(score, 0, 1);
    expect(collapsed).toHaveLength(1);
    const mnx = condensingMnx(deleteNote(score, collapsed[0]!));
    for (const part of mnx.parts) {
      expect(part.measures[1]!.sequences[0]!.content).toEqual([
        { type: "event", duration: { base: "whole" }, rest: {} },
      ]);
    }
  });

  it.each([
    { ...secondBarNote, pitch: 35 },
    { ...secondBarNote, duration: DURATIONS[2] },
  ])("deletes a split condensed note without deleting the other flute's note", (other) => {
    const score = writeNote(writeNote(INITIAL_SCORE, 1, secondBarNote), 2, other);
    const split = notesOnStaff(score, 0, 1);
    expect(split).toHaveLength(2);
    const updated = deleteNote(
      score,
      split.find(({ note }) => note === secondBarNote)!,
    );
    expect(notesOnStaff(updated, 0, 1).map(({ note, parts }) => [note, parts])).toEqual([[other, ["flute2"]]]);
  });

  it("deletes from a blue staff without changing the matching note in the other flute", () => {
    const score = writeNote(INITIAL_SCORE, 0, secondBarNote);
    const [selection] = notesOnStaff(score, 2, 1);
    const updated = deleteNote(score, selection!);
    expect(notesOnStaff(updated, 2, 1)).toEqual([]);
    expect(notesOnStaff(updated, 0, 1).map(({ note, parts }) => [note, parts])).toEqual([[secondBarNote, ["flute1"]]]);
  });
});
