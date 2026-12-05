import type { SMUFL } from "../palette";

export function standardClefGlyphKey(sign: string, octave?: number): keyof typeof SMUFL | undefined {
  if (sign === "G") {
    if (octave === -2) return "gClef15mb";
    if (octave === -1) return "gClef8vb";
    if (octave === 1) return "gClef8va";
    if (octave === 2) return "gClef15ma";
    return "gClef";
  }
  if (sign === "F") {
    if (octave === -2) return "fClef15mb";
    if (octave === -1) return "fClef8vb";
    if (octave === 1) return "fClef8va";
    if (octave === 2) return "fClef15ma";
    return "fClef";
  }
  if (sign === "C") return octave === -1 ? "cClef8vb" : "cClef";
  return undefined;
}
