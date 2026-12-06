import type { Octave, Pitch, Step } from "@viritura/core";
import { pitchToMidi } from "@viritura/core";

const NATURALS: readonly (readonly [Step, number])[] = [
  ["C", 0],
  ["D", 2],
  ["E", 4],
  ["F", 5],
  ["G", 7],
  ["A", 9],
  ["B", 11],
];

/** Lowest and highest open-string pitches the tuning editor offers (B0..E6). */
export const MIN_STRING_MIDI = 23;
export const MAX_STRING_MIDI = 88;

/** Spell a MIDI pitch, preferring naturals, then flats or sharps. */
export function spellTuningMidi(midi: number, preferFlat: boolean): Pitch {
  const octave = Math.floor(midi / 12) - 1;
  const pc = midi - (octave + 1) * 12;
  const natural = NATURALS.find(([, semis]) => semis === pc);
  if (natural) return { step: natural[0], octave: octave as Octave };
  const target = preferFlat ? pc + 1 : pc - 1;
  const [step, semis] = NATURALS.find(([, s]) => s === target)!;
  return { step, octave: octave as Octave, alter: pc - semis };
}

/** Retune an open string by `semitones`, clamped to the editor's string range. */
export function stepTuningPitch(pitch: Pitch, semitones: number): Pitch {
  const midi = Math.min(MAX_STRING_MIDI, Math.max(MIN_STRING_MIDI, pitchToMidi(pitch) + semitones));
  return spellTuningMidi(midi, semitones < 0);
}

/** Display name such as "E2", "F♯3" or "B♭1". */
export function tuningPitchLabel(pitch: Pitch): string {
  const alter = pitch.alter ?? 0;
  const accidental = alter > 0 ? "♯".repeat(alter) : "♭".repeat(-alter);
  return `${pitch.step}${accidental}${pitch.octave}`;
}
