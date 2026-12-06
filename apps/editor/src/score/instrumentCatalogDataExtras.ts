/**
 * INSTRUMENT_CATALOG (extras) — keyboards, voices, plucked strings, strings.
 * Concatenated with the primary file in InstrumentCatalog.ts.
 * Split for the lint max-lines threshold.
 *
 * Bowed-string range references, using sounding pitch:
 * https://modwheel.net/guides/orchestral-instrument-ranges
 * https://orchestralibrary.com/reftables/rang.html
 *
 * Double-bass harmonics and low-extension context:
 * https://andrewhugill.com/OrchestraManual/bass_muteharmonics.html
 * https://iro.uiowa.edu/esploro/outputs/doctoral/The-double-bass-extension-a-compendium/9984097365702771
 */

import type { CatalogInstrument, ClefDef } from "./InstrumentCatalog";

const TREBLE: ClefDef = { sign: "G", staffPosition: -2 };
const BASS: ClefDef = { sign: "F", staffPosition: 2 };
const ALTO: ClefDef = { sign: "C", staffPosition: 0 };
// Fretted instruments are entered at concert pitch under an octave-down clef so
// note pitches match the sounding open-string pitches used for tablature.
// Revisit once MNX settles how tablature parts express octave transposition
// (w3c-cg/mnx#580, w3c-cg/mnx#581).
const TREBLE_8VB: ClefDef = { ...TREBLE, octave: -1 };
const BASS_8VB: ClefDef = { ...BASS, octave: -1 };
const _TENOR: ClefDef = { sign: "C", staffPosition: 2 };

export const INSTRUMENT_CATALOG_EXTRAS: CatalogInstrument[] = [
  // ═══ KEYBOARDS ═══
  {
    id: "keyboard.piano",
    name: "Piano",
    shortName: "Pno.",
    family: "keyboards",
    staves: 2,
    clefs: { 1: TREBLE, 2: BASS },
    bracketSymbol: "brace",
    midiProgram: 0,
    scoreOrder: 0,
    rangeLow: 21,
    rangeHigh: 108,
  },
  {
    id: "keyboard.harpsichord",
    name: "Harpsichord",
    shortName: "Hpsd.",
    family: "keyboards",
    staves: 2,
    clefs: { 1: TREBLE, 2: BASS },
    bracketSymbol: "brace",
    midiProgram: 6,
    scoreOrder: 1,
    rangeLow: 29,
    rangeHigh: 89,
  },
  {
    id: "keyboard.celesta",
    name: "Celesta",
    shortName: "Cel.",
    family: "keyboards",
    staves: 2,
    clefs: { 1: TREBLE, 2: BASS },
    bracketSymbol: "brace",
    midiProgram: 8,
    scoreOrder: 2,
    rangeLow: 60,
    rangeHigh: 108,
  },
  {
    id: "keyboard.organ",
    name: "Organ",
    shortName: "Org.",
    family: "keyboards",
    staves: 2,
    clefs: { 1: TREBLE, 2: BASS },
    bracketSymbol: "brace",
    midiProgram: 19,
    scoreOrder: 3,
    rangeLow: 36,
    rangeHigh: 96,
  },
  {
    id: "keyboard.accordion",
    name: "Accordion",
    shortName: "Acc.",
    family: "keyboards",
    staves: 2,
    clefs: { 1: TREBLE, 2: BASS },
    bracketSymbol: "brace",
    midiProgram: 21,
    scoreOrder: 4,
    rangeLow: 36,
    rangeHigh: 96,
  },

  // ═══ VOICES ═══
  {
    id: "voice.soprano",
    name: "Soprano",
    shortName: "S.",
    family: "voices",
    staves: 1,
    clefs: { 1: TREBLE },
    midiProgram: 52,
    scoreOrder: 0,
    rangeLow: 60,
    rangeHigh: 84,
  },
  {
    id: "voice.mezzo-soprano",
    name: "Mezzo-Soprano",
    shortName: "Ms.",
    family: "voices",
    staves: 1,
    clefs: { 1: TREBLE },
    midiProgram: 52,
    scoreOrder: 1,
    rangeLow: 57,
    rangeHigh: 81,
  },
  {
    id: "voice.alto",
    name: "Alto",
    shortName: "A.",
    family: "voices",
    staves: 1,
    clefs: { 1: TREBLE },
    midiProgram: 52,
    scoreOrder: 2,
    rangeLow: 53,
    rangeHigh: 77,
  },
  {
    id: "voice.tenor",
    name: "Tenor",
    shortName: "T.",
    family: "voices",
    staves: 1,
    clefs: { 1: TREBLE },
    midiProgram: 52,
    scoreOrder: 3,
    rangeLow: 48,
    rangeHigh: 72,
  },
  {
    id: "voice.baritone",
    name: "Baritone",
    shortName: "Bar.",
    family: "voices",
    staves: 1,
    clefs: { 1: BASS },
    midiProgram: 52,
    scoreOrder: 4,
    rangeLow: 45,
    rangeHigh: 69,
  },
  {
    id: "voice.bass",
    name: "Bass",
    shortName: "B.",
    family: "voices",
    staves: 1,
    clefs: { 1: BASS },
    midiProgram: 52,
    scoreOrder: 5,
    rangeLow: 40,
    rangeHigh: 64,
  },

  // ═══ PLUCKED STRINGS ═══
  {
    id: "pluck.harp",
    name: "Harp",
    shortName: "Hp.",
    family: "plucked",
    staves: 2,
    clefs: { 1: TREBLE, 2: BASS },
    bracketSymbol: "brace",
    midiProgram: 46,
    scoreOrder: 0,
    rangeLow: 24,
    rangeHigh: 103,
  },
  {
    id: "pluck.guitar",
    name: "Guitar",
    shortName: "Gtr.",
    family: "plucked",
    staves: 1,
    clefs: { 1: TREBLE_8VB },
    midiProgram: 24,
    scoreOrder: 1,
    rangeLow: 40,
    rangeHigh: 88,
  },
  {
    id: "pluck.guitar.electric",
    name: "Electric Guitar",
    shortName: "E.Gtr.",
    family: "plucked",
    staves: 1,
    clefs: { 1: TREBLE_8VB },
    midiProgram: 27,
    scoreOrder: 2,
    rangeLow: 40,
    rangeHigh: 88,
  },
  {
    id: "pluck.bass.electric",
    name: "Bass Guitar",
    shortName: "B.Gtr.",
    family: "plucked",
    staves: 1,
    clefs: { 1: BASS_8VB },
    midiProgram: 33,
    scoreOrder: 3,
    rangeLow: 28,
    rangeHigh: 67,
  },
  {
    id: "pluck.ukulele",
    name: "Ukulele",
    shortName: "Uke.",
    family: "plucked",
    staves: 1,
    clefs: { 1: TREBLE },
    midiProgram: 24,
    scoreOrder: 4,
    rangeLow: 60,
    rangeHigh: 84,
  },
  {
    id: "pluck.mandolin",
    name: "Mandolin",
    shortName: "Mand.",
    family: "plucked",
    staves: 1,
    clefs: { 1: TREBLE },
    midiProgram: 24,
    scoreOrder: 5,
    rangeLow: 55,
    rangeHigh: 90,
  },

  // ═══ STRINGS ═══
  {
    id: "strings.violin",
    name: "Violin",
    shortName: "Vln.",
    family: "strings",
    staves: 1,
    clefs: { 1: TREBLE },
    midiProgram: 40,
    scoreOrder: 0,
    rangeLow: 55,
    rangeHigh: 100,
    standardRangeHigh: 93, // Above A6 is high section writing; E7 is a full-range limit.
  },
  {
    id: "strings.viola",
    name: "Viola",
    shortName: "Vla.",
    family: "strings",
    staves: 1,
    clefs: { 1: ALTO },
    midiProgram: 41,
    scoreOrder: 1,
    rangeLow: 48,
    rangeHigh: 88,
    standardRangeHigh: 81, // Above A5 is high section writing; E6 is a full-range limit.
  },
  {
    id: "strings.cello",
    name: "Cello",
    shortName: "Vc.",
    family: "strings",
    staves: 1,
    clefs: { 1: BASS },
    midiProgram: 42,
    scoreOrder: 2,
    rangeLow: 36,
    rangeHigh: 81,
    standardRangeHigh: 76, // Above E5 is high section writing; A5 is a full-range limit.
  },
  {
    id: "strings.contrabass",
    name: "Double Bass",
    shortName: "Cb.",
    family: "strings",
    staves: 1,
    clefs: { 1: BASS },
    transposition: { halfSteps: 12, staffDistance: 7 },
    midiProgram: 43,
    scoreOrder: 3,
    rangeLow: 23,
    rangeHigh: 74,
    standardRangeLow: 28, // B0 needs a fifth string; C1 through D-sharp1 can use a low-C extension.
    standardRangeHigh: 67, // G-sharp4 through D5 are high-register cautions.
  },
];
