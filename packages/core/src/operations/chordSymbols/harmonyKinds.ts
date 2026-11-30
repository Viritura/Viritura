import type { ChordQuality, ChordSymbol } from "../../model";

export interface HarmonyKindChord {
  quality: ChordQuality;
  extension?: ChordSymbol["extension"];
}

/** MusicXML `<kind>` values (also used by Finale chord suffixes) mapped to Viritura chord qualities. */
export const HARMONY_KIND_CHORDS: Readonly<Record<string, HarmonyKindChord>> = {
  major: { quality: "major" },
  minor: { quality: "minor" },
  augmented: { quality: "augmented" },
  diminished: { quality: "diminished" },
  dominant: { quality: "dominant", extension: 7 },
  "major-seventh": { quality: "major", extension: 7 },
  "minor-seventh": { quality: "minor", extension: 7 },
  "diminished-seventh": { quality: "diminished", extension: 7 },
  "augmented-seventh": { quality: "augmented", extension: 7 },
  "half-diminished": { quality: "half-diminished", extension: 7 },
  "major-minor": { quality: "minor-major", extension: 7 },
  "major-sixth": { quality: "major", extension: 6 },
  "minor-sixth": { quality: "minor", extension: 6 },
  "dominant-ninth": { quality: "dominant", extension: 9 },
  "major-ninth": { quality: "major", extension: 9 },
  "minor-ninth": { quality: "minor", extension: 9 },
  "dominant-11th": { quality: "dominant", extension: 11 },
  "major-11th": { quality: "major", extension: 11 },
  "minor-11th": { quality: "minor", extension: 11 },
  "dominant-13th": { quality: "dominant", extension: 13 },
  "major-13th": { quality: "major", extension: 13 },
  "minor-13th": { quality: "minor", extension: 13 },
  power: { quality: "power" },
  "suspended-second": { quality: "suspended2" },
  "suspended-fourth": { quality: "suspended4" },
};

export function harmonyKindChord(kind: string): HarmonyKindChord | undefined {
  return Object.hasOwn(HARMONY_KIND_CHORDS, kind) ? HARMONY_KIND_CHORDS[kind] : undefined;
}
