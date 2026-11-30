import { DURATION_BEATS, type Duration, type NoteValueBase } from "@viritura/core";
import { add, fraction, type Fraction } from "./fractions";

/** MuseScore durationType/baseNote names, longest first; each equals its MNX base. */
export const MUSESCORE_DURATION_BASES = [
  "longa",
  "breve",
  "whole",
  "half",
  "quarter",
  "eighth",
  "16th",
  "32nd",
  "64th",
  "128th",
  "256th",
  "512th",
  "1024th",
] as const satisfies readonly NoteValueBase[];

export type MuseScoreDurationBase = (typeof MUSESCORE_DURATION_BASES)[number];

const SUPPORTED_BASES: ReadonlySet<string> = new Set(MUSESCORE_DURATION_BASES);

export function museScoreDurationBase(name: string): MuseScoreDurationBase | undefined {
  return SUPPORTED_BASES.has(name) ? (name as MuseScoreDurationBase) : undefined;
}

export function durationAsWhole(duration: Duration, path?: string): Fraction {
  let result = fraction(DURATION_BEATS[duration.base] * 1024, 4096, path);
  let dot = result;
  for (let index = 0; index < (duration.dots ?? 0); index++) {
    dot = fraction(dot.numerator, dot.denominator * 2, path);
    result = add(result, dot);
  }
  return result;
}
