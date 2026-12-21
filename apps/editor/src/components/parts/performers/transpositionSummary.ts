import type { Part } from "@viritura/core";
import { isPercussionPart } from "../../../score/kitInput";
import { partHasStringTuning } from "../../../score/tablature";

const NUMBERS = ["unison", "second", "third", "fourth", "fifth", "sixth", "seventh"] as const;
const MAJOR_SEMITONES = [0, 2, 4, 5, 7, 9, 11] as const;
const PERFECT = new Set([0, 3, 4]);

const PERFECT_QUALITIES: Readonly<Record<number, string>> = { [-1]: "diminished", 0: "perfect", 1: "augmented" };
const MAJOR_QUALITIES: Readonly<Record<number, string>> = {
  [-2]: "diminished",
  [-1]: "minor",
  0: "major",
  1: "augmented",
};

function qualityOf(step: number, deviation: number): string | undefined {
  return (PERFECT.has(step) ? PERFECT_QUALITIES : MAJOR_QUALITIES)[deviation];
}

function withArticle(phrase: string): string {
  return /^[aeiou]/.test(phrase) ? `an ${phrase}` : `a ${phrase}`;
}

function octavePhrase(octaves: number): string {
  return octaves === 1 ? "an octave" : `${octaves === 2 ? "two" : octaves} octaves`;
}

/**
 * Describe where an instrument sounds relative to its written pitch, such as
 * "Sounds an octave higher" or "Sounds a major second lower". MNX intervals
 * run from sounding to written, so the sounding interval is their inverse.
 */
export function soundingIntervalSummary(halfSteps: number, staffDistance: number): string {
  if (halfSteps === 0 && staffDistance === 0) return "Concert pitch";
  const semitones = -halfSteps;
  const steps = -staffDistance;
  const direction = steps > 0 || (steps === 0 && semitones > 0) ? "higher" : "lower";
  const absSteps = Math.abs(steps);
  const absSemitones = Math.abs(semitones);
  const octaves = Math.floor(absSteps / 7);
  const step = absSteps % 7;
  const quality = qualityOf(step, absSemitones - octaves * 12 - MAJOR_SEMITONES[step]!);
  if (!quality) return `Sounds ${absSemitones} semitones ${direction}`;
  if (step === 0 && quality === "perfect") return `Sounds ${octavePhrase(octaves)} ${direction}`;
  const simple = withArticle(`${quality} ${NUMBERS[step]}`);
  if (octaves === 0) return `Sounds ${simple} ${direction}`;
  return `Sounds ${octavePhrase(octaves)} and ${simple} ${direction}`;
}

/** One-line transposition and tuning summary for an instrument. */
export function transpositionSummary(part: Part): string {
  if (isPercussionPart(part)) return "Percussion map";
  const interval = part.transposition?.interval;
  const parts = [soundingIntervalSummary(interval?.halfSteps ?? 0, interval?.staffDistance ?? 0)];
  if (part.transposition?.prefersWrittenPitches) parts.push("shown at written pitch");
  if (partHasStringTuning(part)) parts.push("custom string tuning");
  return parts.join(", ");
}
