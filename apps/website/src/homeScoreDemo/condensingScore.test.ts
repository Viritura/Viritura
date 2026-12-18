import { describe, expect, it } from "vitest";
import { condensingMnx, DURATIONS, INITIAL_SCORE, snapStep, writeNote, type DemoNote } from "./condensingScore";

describe("condensing demo note entry", () => {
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
});
