export interface ConversionCoverageItem {
  name: string;
  description: string;
}

export const NATIVE_MNX_COVERAGE: readonly ConversionCoverageItem[] = [
  {
    name: "Caesuras",
    description: "Caesuras on notes and ordinary rests are native. Caesuras on full-measure rests need extensions.",
  },
  {
    name: "Arpeggios and non-arpeggios",
    description: "Supported rolled-chord spans, roll directions, and no-roll brackets are native.",
  },
  {
    name: "Text expressions",
    description: "Positioned text such as dolce and espressivo is native. Some source formatting needs extensions.",
  },
  {
    name: "Coda",
    description: "Coda position, SMuFL symbol, and color are native.",
  },
];

export const VIRITURA_EXTENSION_COVERAGE: readonly ConversionCoverageItem[] = [
  {
    name: "Trills, mordents, and turns",
    description: "Trills and supported mordent/turn variants are preserved as rendered ornament extensions.",
  },
  { name: "Rehearsal marks", description: "Rehearsal letters and numbers are preserved above the system." },
  { name: "Pedal markings", description: "Sustain and sostenuto pedal spans are preserved." },
  { name: "Fingerings", description: "Numeric fingerings from 0 through 5 are preserved." },
  {
    name: "Score metadata",
    description: "Titles, creators, work details, and movement details are preserved.",
  },
  {
    name: "Glissando and slide",
    description: "Paired straight and wavy lines, including text labels, are preserved and rendered.",
  },
  {
    name: "Chord symbols",
    description: "Common chord symbols and supported chord diagrams are preserved.",
  },
];

export const SUPPORTED_TARGET_IMPORT_GAPS: readonly ConversionCoverageItem[] = [
  {
    name: "Advanced chord-symbol details",
    description: "Some MusicXML chord kinds and chord-diagram appearance details are not preserved.",
  },
  {
    name: "Font and element styling",
    description:
      "The importer preserves color on some markings. Text formatting is partially preserved with extensions.",
  },
];

export const LIMITED_MUSICXML_COVERAGE: readonly ConversionCoverageItem[] = [
  { name: "Shake ornament", description: "Dropped; the importer has no shake mapping." },
  { name: "Figured bass", description: "Dropped; no MNX or Viritura conversion target is implemented." },
  {
    name: "Other technical notation",
    description:
      "Harmonics, open strings, plucks, and other technical marks are not imported. Bow directions and fingerings are handled separately.",
  },
  { name: "Guitar bends", description: "Dropped; no conversion target is implemented." },
  { name: "Stemless and double stems", description: "MusicXML stem values none and double are dropped." },
];
