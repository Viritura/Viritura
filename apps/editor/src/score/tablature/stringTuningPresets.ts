import type { Octave, Pitch, Step } from "@viritura/core";
import { pitchToMidi } from "@viritura/core";

export interface StringTuningPreset {
  id: string;
  name: string;
  /** Sounding open-string pitches, string 1 (highest) first, as in MNX `stringConfigs`. */
  strings: readonly Pitch[];
}

function parsePitch(name: string): Pitch {
  const match = /^([A-G])([#b]?)(\d)$/.exec(name);
  if (!match) throw new Error(`Invalid preset pitch ${name}`);
  const pitch: Pitch = { step: match[1] as Step, octave: Number(match[3]) as Octave };
  if (match[2] === "#") pitch.alter = 1;
  if (match[2] === "b") pitch.alter = -1;
  return pitch;
}

function preset(id: string, name: string, highToLow: string): StringTuningPreset {
  return { id, name, strings: highToLow.split(" ").map(parsePitch) };
}

export const STRING_TUNING_PRESETS: readonly StringTuningPreset[] = [
  preset("guitar-standard", "Guitar: standard (EADGBE)", "E4 B3 G3 D3 A2 E2"),
  preset("guitar-drop-d", "Guitar: drop D", "E4 B3 G3 D3 A2 D2"),
  preset("guitar-dadgad", "Guitar: DADGAD", "D4 A3 G3 D3 A2 D2"),
  preset("guitar-open-g", "Guitar: open G", "D4 B3 G3 D3 G2 D2"),
  preset("guitar-half-step-down", "Guitar: half step down", "Eb4 Bb3 Gb3 Db3 Ab2 Eb2"),
  preset("guitar-7-string", "Guitar: 7-string", "E4 B3 G3 D3 A2 E2 B1"),
  preset("bass-4", "Bass: 4-string", "G2 D2 A1 E1"),
  preset("bass-5", "Bass: 5-string", "G2 D2 A1 E1 B0"),
  preset("ukulele", "Ukulele: standard (GCEA)", "A4 E4 C4 G4"),
  preset("mandolin", "Mandolin", "E5 A4 D4 G3"),
  preset("banjo-5", "Banjo: open G (5-string)", "D4 B3 G3 D3 G4"),
];

const DEFAULT_PRESET_BY_INSTRUMENT: Readonly<Record<string, string>> = {
  "pluck.guitar": "guitar-standard",
  "pluck.guitar.electric": "guitar-standard",
  "pluck.bass.electric": "bass-4",
  "pluck.ukulele": "ukulele",
  "pluck.mandolin": "mandolin",
};

export function getStringTuningPreset(id: string): StringTuningPreset | undefined {
  return STRING_TUNING_PRESETS.find((p) => p.id === id);
}

/** The tuning a new configuration starts from for a catalog instrument. */
export function defaultStringTuningPreset(instrumentId: string | undefined): StringTuningPreset {
  const id = (instrumentId && DEFAULT_PRESET_BY_INSTRUMENT[instrumentId]) || "guitar-standard";
  return getStringTuningPreset(id)!;
}

/** Instruments whose catalog entry has a default string tuning. */
export function hasDefaultStringTuning(instrumentId: string | undefined): boolean {
  return !!instrumentId && Object.hasOwn(DEFAULT_PRESET_BY_INSTRUMENT, instrumentId);
}

/** Preset id whose strings sound the same pitches, or "" for a custom tuning. */
export function matchStringTuningPreset(strings: readonly Pitch[]): string {
  const midi = strings.map(pitchToMidi);
  const match = STRING_TUNING_PRESETS.find(
    (p) => p.strings.length === midi.length && p.strings.every((s, i) => pitchToMidi(s) === midi[i]),
  );
  return match?.id ?? "";
}
