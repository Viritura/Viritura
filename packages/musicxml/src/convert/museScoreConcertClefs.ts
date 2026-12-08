import { childText, findChild, findChildren } from "../xmlHelpers";
import type { MnxPart } from "../types";

// MuseScore's instrument templates give each octave-transposing instrument a
// plain clef for its written part and an octave clef for concert pitch (double
// bass: F and F8vb). Its concert-score export writes only the concert clef, puts
// the octave in <for-part><part-transpose>, and never writes the <part-clef>
// that would restore the written clef. By convention these instruments are
// written at the octave with a plain clef in every score, which MNX expresses
// with `prefersWrittenPitches`, so the octave clef is put back to the plain one.
// Templates: https://github.com/musescore/MuseScore/blob/efc3324396d1f2825ce5c1a5a19ef11bfa197a50/share/instruments/instruments.xml
//
// Several instrument sounds are shared with templates that aren't pure octaves
// (E♭ piccolo, B♭ bass trumpet) or have no transposition (nylon-string guitar,
// tenor voice); matching the part-transpose octave keeps those unchanged.
const CONCERT_CLEFS: { octave: number; signs: readonly string[]; sounds: readonly string[] }[] = [
  { octave: 1, signs: ["G"], sounds: ["wind.flutes.flute.piccolo", "pitched-percussion.xylophone"] },
  {
    octave: 1,
    signs: ["G", "F"],
    sounds: ["keyboard.celesta", "pitched-percussion.handbells", "pitched-percussion.handchimes"],
  },
  { octave: 2, signs: ["G"], sounds: ["pitched-percussion.glockenspiel", "metal.crotales"] },
  {
    octave: -1,
    signs: ["G"],
    sounds: [
      "pluck.guitar.electric",
      "pluck.guitar.acoustic",
      "pluck.guitar.nylon-string",
      "pluck.oud",
      "wind.flutes.flute.bass",
      "wind.reed.heckelphone",
      "wind.reed.saxophone.melody",
      "brass.trumpet.bass",
    ],
  },
  {
    octave: -1,
    signs: ["F"],
    sounds: [
      "strings.contrabass",
      "strings.group",
      "wind.reed.contrabassoon",
      "pluck.bass",
      "pluck.bass.electric",
      "pluck.bass.fretless",
      "pluck.bass.acoustic",
    ],
  },
  { octave: -2, signs: ["F"], sounds: ["strings.octobass"] },
];

export function isMuseScoreExport(root: Element): boolean {
  const identification = findChild(root, "identification");
  const encoding = identification && findChild(identification, "encoding");
  if (!encoding) return false;
  return findChildren(encoding, "software").some((software) => software.textContent?.trim().startsWith("MuseScore"));
}

/**
 * Turns the concert clefs MuseScore wrote for an octave-transposing part back
 * into its written clefs. `forPart` is the part's `<for-part>` in a MuseScore
 * concert-score export.
 */
export function restoreMuseScoreWrittenClefs(part: MnxPart, forPart: Element, instrumentSound?: string): void {
  const transpose = findChild(forPart, "part-transpose");
  if (!transpose || findChild(forPart, "part-clef")) return;
  const [diatonic, chromatic, octave] = ["diatonic", "chromatic", "octave-change"].map((name) =>
    parseInt(childText(transpose, name) ?? "0", 10),
  );
  if (diatonic !== 0 || chromatic !== 0) return;
  const concert = CONCERT_CLEFS.find(
    (entry) => entry.octave === octave && instrumentSound !== undefined && entry.sounds.includes(instrumentSound),
  );
  if (!concert) return;
  for (const { clef } of part.measures.flatMap((measure) => measure.clefs ?? [])) {
    if (clef.octave === octave && concert.signs.includes(clef.sign)) delete clef.octave;
  }
}
