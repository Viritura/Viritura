// MNX Parser — parseGlobal (split from parser.ts)
//
// Schema-defined inputs (sounds, lyrics, measure-global, time, key,
// barline, ending, tempo, segno, fine, jump, coda, dynamic-groups,
// ottava, rhythmic-position, measure-rhythmic-position, repeat-start,
// repeat-end)
// now consume the generated Raw* types — schema drift surfaces as a
// compile error here.
//
// Viritura vendor extensions (pedal, chordSymbol, textExpression,
// coda) are NOT defined in the MNX schema, so their inputs remain
// Record<string, unknown>. See docs/spec/viritura-extensions.md for
// the layered types.

import type { GlobalLyrics, LyricLineMetadataEntry } from "@viritura/core";
import type { Sound } from "@viritura/core";
import { canonicalGlobalFermatas, compileClickSettings, generateId, measureTempoInstructions } from "@viritura/core";
import { parseGlobalCaesura } from "./globalCaesura";
import type {
  GlobalMeasure,
  RhythmicPosition,
  Tempo,
  TempoNoteValue,
  TempoPresentation,
  Swing,
  DynamicGroup,
  DynamicGroupBase,
  MeasureRhythmicPosition,
  Ottava,
  Pedal,
  PedalType,
  PedalLineStyle,
  Segno,
  Fine,
  Jump,
  Coda,
  MarkerText,
  GradualTempo,
  RepeatStart,
  RepeatEnd,
  Ending,
  TextExpression,
  ExpressionPlacement,
  ChordSymbol,
  ChordRoot,
} from "@viritura/core";
import type { TimeSignature } from "@viritura/core";
import type { KeySignature } from "@viritura/core";
import type { Barline } from "@viritura/core";
import type { NoteValueBase, BarlineType } from "@viritura/core";

import type {
  SoundsGlobal as RawSoundsGlobal,
  LyricsGlobal as RawLyricsGlobal,
  MeasureGlobal as RawMeasureGlobal,
  RhythmicPosition as RawRhythmicPosition,
  MeasureRhythmicPosition as RawMeasureRhythmicPosition,
  Tempo as RawTempo,
  NoteValue as RawNoteValue,
  DynamicGroups as RawDynamicGroups,
  Ottava as RawOttava,
  Segno as RawSegno,
  Fine as RawFine,
  Jump as RawJump,
  Coda as RawCoda,
  Ending as RawEnding,
  RepeatStart as RawRepeatStart,
  RepeatEnd as RawRepeatEnd,
  Time as RawTime,
  Key as RawKey,
  Barline as RawBarline,
  PositionedText as RawPositionedText,
} from "@viritura/core/raw";
import type {
  DynamicGroupExtensions as RawDynamicGroupExt,
  MeasureGlobalExtensions as RawMeasureGlobalExt,
  TimeExtensions as RawTimeExtensions,
  Pedal as RawPedal,
  ChordSymbol as RawChordSymbol,
  ChordRoot as RawChordRoot,
  MarkerText as RawMarkerText,
  MarkerTexts as RawMarkerTexts,
  GradualTempo as RawGradualTempo,
  TempoExtensions as RawTempoExt,
  Swing as RawSwing,
} from "@viritura/core/raw-viritura";

import { parseTextContent } from "./textContent";
import { parseStaffTextFramePresentation, parseTextFramePagePosition } from "./staffTextFrame";
import { parseSystemText } from "./systemText";
import {
  measureGlobalExtensions,
  swing as validateSwing,
  gradualTempo as validateGradualTempo,
} from "./standaloneValidators";

/** Untyped vendor-extension payload — used only for fields outside the
 * extensions schema (e.g. legacy `times` on repeat-start, atonal key flag). */
type VendorObj = Record<string, unknown>;

// ═══════════════════════════════════════════
// Global sounds (drum-kit / GM sound registry)
// ═══════════════════════════════════════════

export function parseGlobalSounds(raw: RawSoundsGlobal): Record<string, Sound> {
  const out: Record<string, Sound> = {};
  for (const key of Object.keys(raw)) {
    const s = raw[key]!;
    const sound: Sound = {};
    if (typeof s.midiNumber === "number") sound.midiNumber = s.midiNumber;
    if (typeof s.name === "string") sound.name = s.name;
    if (typeof s.id === "string") sound.id = s.id;
    out[key] = sound;
  }
  return out;
}

// ═══════════════════════════════════════════
// Global lyrics
// ═══════════════════════════════════════════

export function parseGlobalLyrics(raw: RawLyricsGlobal): GlobalLyrics {
  const result: GlobalLyrics = { lineOrder: raw.lineOrder };
  if (raw.lineMetadata) {
    const entries: Record<string, LyricLineMetadataEntry> = {};
    for (const key of Object.keys(raw.lineMetadata)) {
      const entry = raw.lineMetadata[key]!;
      const parsed: LyricLineMetadataEntry = {};
      if (entry.label) parsed.label = entry.label;
      if (entry.lang) parsed.lang = entry.lang;
      entries[key] = parsed;
    }
    result.lineMetadata = entries;
  }
  return result;
}

// ═══════════════════════════════════════════
// Global measures
// ═══════════════════════════════════════════

export function parseGlobalMeasures(arr: RawMeasureGlobal[] | undefined): GlobalMeasure[] {
  if (!arr) return [];
  const measures = arr.map(parseGlobalMeasure);
  compileClickSettings(
    measures.map((measure) => ({ time: measure.time, instructions: measureTempoInstructions(measure) })),
  );
  return measures;
}

function parseGlobalMeasure(raw: RawMeasureGlobal): GlobalMeasure {
  rejectRetiredNavigationExtensions(raw);
  const measure: GlobalMeasure = parseGlobalCaesura(raw.caesura);

  if (raw.id) measure.id = raw.id;
  if (raw.number !== undefined) measure.number = raw.number;

  if (raw.time) measure.time = parseTimeSignature(raw.time);
  if (raw.key) measure.key = parseKeySignature(raw.key);
  if (raw.barline) measure.barline = parseBarline(raw.barline);

  if (raw.repeatStart !== undefined) {
    measure.repeatStart = parseRepeatStart(raw.repeatStart);
  }
  if (raw.repeatEnd !== undefined) {
    measure.repeatEnd = parseRepeatEnd(raw.repeatEnd);
  }
  if (raw.ending !== undefined) {
    measure.ending = parseEnding(raw.ending);
  }
  if (raw.tempos) {
    measure.tempos = raw.tempos.map(parseTempo);
  }
  if (raw.segno) measure.segno = parseSegno(raw.segno);
  if (raw.fine) measure.fine = parseFine(raw.fine);
  if (raw.coda) measure.coda = parseCoda(raw.coda);
  if (raw.jump) measure.jump = parseJump(raw.jump);

  // _x.viritura vendor extensions on the global measure
  const viritura = raw._x?.["viritura"] as RawMeasureGlobalExt | undefined;
  if (viritura) {
    applyGlobalFermatas(measure, viritura);
    if (viritura.tempos !== undefined) measure.tempos = parseVendorTempos(raw, viritura);
    if (viritura.senzaMisura && measure.time) measure.time.display = "senzaMisura";
    if (viritura.rehearsalMark) {
      const rm = viritura.rehearsalMark;
      measure.rehearsalMark = { text: parseTextContent(rm.text) ?? [] };
      if (rm.style) measure.rehearsalMark.style = rm.style;
      applyManualPlacement(measure.rehearsalMark, rm as VendorObj);
    }
    applyMarkerTextExtension(measure, viritura.markerText);
    if (viritura.systemText !== undefined) measure.systemText = parseSystemText(viritura.systemText);
    if (viritura.gradualTempo) {
      measure.gradualTempo = parseGradualTempo(viritura.gradualTempo);
    }
    if (viritura.chordSymbols) {
      measure.chordSymbols = viritura.chordSymbols.map(parseChordSymbol);
    }
  }

  return measure;
}

function applyGlobalFermatas(measure: GlobalMeasure, viritura: RawMeasureGlobalExt): void {
  if (viritura.fermatas === undefined) return;
  if (!measureGlobalExtensions(viritura)) throw new Error("Invalid global fermata extensions.");
  const fermatas = viritura.fermatas.map((fermata) => ({
    ...fermata,
    position: parseRhythmicPosition(fermata.position),
  }));
  canonicalGlobalFermatas(fermatas);
  measure.fermatas = fermatas;
}

function parseVendorTempos(raw: RawMeasureGlobal, viritura: RawMeasureGlobalExt): Tempo[] {
  if (raw.tempos?.length) throw new Error("Viritura tempos cannot coexist with standard measure tempos.");
  if (!measureGlobalExtensions(viritura)) throw new Error("Invalid Viritura tempo instructions.");
  if (!viritura.tempos) throw new Error("Viritura tempo instructions are missing.");
  return viritura.tempos.map((instruction): Tempo => {
    const presentation: TempoPresentation = {
      clickSubdivision: instruction.clickSubdivision,
      clickGrouping: instruction.clickGrouping,
      text: instruction.text,
      showText: instruction.showText,
      showMetronomeMark: instruction.showMetronomeMark,
    };
    if (instruction.location) presentation.location = parseRhythmicPosition(instruction.location);
    applyManualPlacement(presentation, instruction as VendorObj);
    if (instruction.bpm !== undefined && instruction.value !== undefined) {
      return {
        ...presentation,
        bpm: instruction.bpm,
        value: parseTempoNoteValue(instruction.value),
        swing: instruction.swing === undefined ? undefined : parseSwing(instruction.swing),
      };
    }
    if (!instruction.swing) {
      if (!instruction.text?.length) throw new Error("A BPM-free tempo requires swing or nonempty text.");
      return { ...presentation, text: instruction.text };
    }
    return { ...presentation, swing: parseSwing(instruction.swing) };
  });
}

function parseRepeatStart(raw: RawRepeatStart): RepeatStart {
  const r: RepeatStart = {};
  // `times` is an extension on top of repeat-start (schema only requires
  // global-attrs); keep the existing parsing behavior.
  const times = (raw as VendorObj)["times"];
  if (typeof times === "number") r.times = times;
  return r;
}

function parseRepeatEnd(raw: RawRepeatEnd): RepeatEnd {
  const r: RepeatEnd = {};
  if (raw.times !== undefined) r.times = raw.times;
  return r;
}

function parseEnding(raw: RawEnding): Ending {
  const ending: Ending = {
    duration: raw.duration,
    numbers: (raw.numbers ?? []) as number[],
  };
  if (raw.open !== undefined) ending.open = raw.open;
  if (raw.color) ending.color = raw.color;
  return ending;
}

// ═══════════════════════════════════════════
// Direction types (tempo, dynamic, ottava, jump markers)
// ═══════════════════════════════════════════

/** Read `manualOffset` ([dx, dy]) and `avoidCollisions` (bool) from a vendor
 *  object onto a target that carries those optional fields. Shared by tempo /
 *  dynamic / rehearsal / expression. */
function applyManualPlacement(
  target: { manualOffset?: [number, number]; avoidCollisions?: boolean },
  src: VendorObj | undefined,
): void {
  if (!src) return;
  const mo = src["manualOffset"];
  if (Array.isArray(mo) && mo.length === 2) {
    const [dx, dy] = mo;
    if (typeof dx === "number" && typeof dy === "number") target.manualOffset = [dx, dy];
  }
  if (typeof src["avoidCollisions"] === "boolean") target.avoidCollisions = src["avoidCollisions"];
}

export function parseRhythmicPosition(raw: RawRhythmicPosition): RhythmicPosition {
  // Schema types fraction as integer-unsigned[]; decoded model wants tuple.
  return { fraction: raw.fraction as [number, number] };
}

function parseTempo(raw: RawTempo): Tempo {
  const tempo: Tempo = {
    bpm: raw.bpm,
    value: parseTempoNoteValue(raw.value),
  };
  if (raw.location) {
    tempo.location = parseRhythmicPosition(raw.location);
  }
  // MNX types `_x` as an opaque vendor dict, so the Viritura payload is cast to
  // its generated `tempo-extensions` type. The runtime checks below still guard
  // the unvalidated parse path, where no schema validation has run.
  const viritura = raw._x?.["viritura"] as RawTempoExt | undefined;
  if (viritura) {
    if (viritura.clickSubdivision !== undefined) {
      const value = viritura.clickSubdivision;
      if (!Number.isInteger(value) || value < 0 || value > 5) {
        throw new Error("Invalid Viritura tempo click subdivision.");
      }
      tempo.clickSubdivision = value;
    }
    if (viritura.clickGrouping !== undefined) tempo.clickGrouping = viritura.clickGrouping;
    if (viritura.swing !== undefined) {
      if (!validateSwing(viritura.swing)) throw new Error("Invalid Viritura tempo swing instruction.");
      tempo.swing = parseSwing(viritura.swing);
    }
    const text = parseTextContent(viritura.text);
    if (text !== undefined) tempo.text = text;
    if (typeof viritura.showMetronomeMark === "boolean") tempo.showMetronomeMark = viritura.showMetronomeMark;
    if (typeof viritura.showText === "boolean") tempo.showText = viritura.showText;
    applyManualPlacement(tempo, viritura as VendorObj);
  }
  return tempo;
}

function parseSwing(raw: RawSwing): Swing {
  if (raw.mode === "straight") return { mode: "straight" };
  return { mode: "swing", subdivision: raw.subdivision, ratio: [raw.ratio[0]!, raw.ratio[1]!] };
}

function parseTempoNoteValue(raw: RawNoteValue): TempoNoteValue {
  const tnv: TempoNoteValue = {
    base: raw.base as NoteValueBase,
  };
  if (raw.dots !== undefined) tnv.dots = raw.dots;
  return tnv;
}

/**
 * Dynamic-group fields that copy across unchanged when present. Listing them
 * keeps the parser's branch count flat as the spec grows.
 */
const DYNAMIC_GROUP_SCALAR_FIELDS = [
  "placement",
  "prefix",
  "staff",
  "suffix",
  "visuallyContinues",
  "voice",
] as const satisfies readonly (keyof DynamicGroupBase & keyof RawDynamicGroups[number])[];

export function parseDynamicGroup(raw: RawDynamicGroups[number]): DynamicGroup {
  const common: Omit<DynamicGroupBase, "type"> = {
    id: raw.id ?? generateId(),
    position: parseRhythmicPosition(raw.position),
  };
  for (const field of DYNAMIC_GROUP_SCALAR_FIELDS) {
    const value = raw[field];
    if (value !== undefined) Object.assign(common, { [field]: value });
  }
  if (raw.glyphs !== undefined) common.glyphs = [...raw.glyphs];
  applyManualPlacement(common, raw._x?.["viritura"] as RawDynamicGroupExt | undefined);

  switch (raw.type) {
    case "immediate":
      return { ...common, type: "immediate", value: raw.value };
    case "gradual":
      return {
        ...common,
        type: "gradual",
        end: parseMeasureRhythmicPosition(raw.end),
        wedgeType: raw.wedgeType,
        ...(raw.value === undefined ? {} : { value: raw.value }),
        ...(raw.staffEnd === undefined ? {} : { staffEnd: raw.staffEnd }),
      };
    case "relative":
      return {
        ...common,
        type: "relative",
        relativeValue: raw.relativeValue,
        ...(raw.value === undefined ? {} : { value: raw.value }),
      };
    case "accent":
      return {
        ...common,
        type: "accent",
        value: raw.value,
        ...(raw.residualValue === undefined ? {} : { residualValue: raw.residualValue }),
        ...(raw.accentPrefix === undefined ? {} : { accentPrefix: raw.accentPrefix }),
        ...(raw.accentSuffix === undefined ? {} : { accentSuffix: raw.accentSuffix }),
      };
    default:
      throw new Error(`Unsupported MNX dynamic group type: ${(raw as { type: string }).type}`);
  }
}

function parseMeasureRhythmicPosition(raw: RawMeasureRhythmicPosition): MeasureRhythmicPosition {
  return {
    measure: raw.measure,
    position: parseRhythmicPosition(raw.position),
  };
}

export function parseOttava(raw: RawOttava): Ottava {
  const ott: Ottava = {
    position: parseRhythmicPosition(raw.position),
    end: parseMeasureRhythmicPosition(raw.end),
    value: raw.value,
  };
  if (raw.placement !== undefined) ott.placement = raw.placement;
  if (raw.staff !== undefined) ott.staff = raw.staff;
  if (raw.voice) ott.voice = raw.voice;
  return ott;
}

// ───────────────────────────────────────────
// Vendor-extension parsers
// ───────────────────────────────────────────

export function parsePedal(raw: RawPedal): Pedal {
  const pedal: Pedal = {
    type: raw.type as PedalType,
    position: parseRhythmicPosition(raw.position),
    end: parseMeasureRhythmicPosition(raw.end),
  };
  if (raw.style) pedal.style = raw.style as PedalLineStyle;
  if (raw.staff !== undefined) pedal.staff = raw.staff;
  if (raw.voice) pedal.voice = raw.voice;
  return pedal;
}

function parseChordRoot(raw: RawChordRoot): ChordRoot {
  const root: ChordRoot = {
    step: raw.step,
  };
  if (raw.alter !== undefined) root.alter = raw.alter;
  return root;
}

function parseChordSymbol(raw: RawChordSymbol): ChordSymbol {
  const cs: ChordSymbol = {
    position: parseRhythmicPosition(raw.position),
  };
  if (raw.root !== undefined) cs.root = parseChordRoot(raw.root);
  if (raw.rawText !== undefined) cs.rawText = raw.rawText;
  if (raw.quality !== undefined) cs.quality = raw.quality;
  if (raw.kindText !== undefined) cs.kindText = raw.kindText;
  if (raw.bass) cs.bass = parseChordRoot(raw.bass);
  if (raw.extension !== undefined) cs.extension = raw.extension;
  if (raw.textOverride !== undefined) cs.textOverride = raw.textOverride;
  if (raw.fretboards !== undefined) cs.fretboards = structuredClone(raw.fretboards);
  if (raw.hide !== undefined) cs.hide = raw.hide;
  return cs;
}

export function parsePositionedText(raw: RawPositionedText): TextExpression {
  const expr: TextExpression = {
    text: parseTextContent(raw.text) ?? [],
    position: raw.position ? parseRhythmicPosition(raw.position) : { fraction: [0, 1] as const },
    type: raw.type ?? "general",
  };
  if (raw.id) expr.id = raw.id;
  if (raw.placement) expr.placement = raw.placement as ExpressionPlacement;
  if (raw.staff !== undefined) expr.staff = raw.staff;
  if (raw.voice) expr.voice = raw.voice;
  const ext = raw._x?.viritura as Record<string, unknown> | undefined;
  const mo = ext?.["manualOffset"];
  if (Array.isArray(mo) && mo.length === 2 && mo.every((value) => typeof value === "number")) {
    expr.manualOffset = [mo[0]!, mo[1]!];
  }
  if (typeof ext?.["avoidCollisions"] === "boolean") expr.avoidCollisions = ext["avoidCollisions"];
  if (ext?.["frame"] !== undefined) expr.frame = parseStaffTextFramePresentation(ext["frame"]);
  if (ext?.["pagePosition"] !== undefined) expr.pagePosition = parseTextFramePagePosition(ext["pagePosition"]);
  return expr;
}

// ───────────────────────────────────────────
// Schema direction markers (segno / fine / jump / coda)
// ───────────────────────────────────────────

function parseSegno(raw: RawSegno): Segno {
  const segno: Segno = {
    location: parseRhythmicPosition(raw.location),
  };
  if (raw.glyph) segno.glyph = raw.glyph;
  if (raw.color) segno.color = raw.color;
  return segno;
}

function parseFine(raw: RawFine): Fine {
  const fine: Fine = {
    location: parseRhythmicPosition(raw.location),
  };
  if (raw.color) fine.color = raw.color;
  return fine;
}

function parseJump(raw: RawJump): Jump {
  if (!["dc", "dcAlCoda", "dcAlFine", "dsAlCoda", "dsAlFine", "segno", "toCoda"].includes(raw.type)) {
    throw new Error(`Unsupported MNX v46 jump type: ${String(raw.type)}`);
  }
  return {
    type: raw.type,
    location: parseRhythmicPosition(raw.location),
  };
}

function parseMarkerText(raw: RawMarkerText, owner: string): MarkerText {
  const content = parseTextContent(raw.content);
  if (!content) throw new Error(`markerText.${owner} must contain at least one text or glyph run.`);
  return { content, placement: raw.placement };
}

/** Attach each authored marker text to its owner; text never floats free of its marker. */
function applyMarkerTextExtension(measure: GlobalMeasure, raw: RawMarkerTexts | undefined): void {
  if (!raw) return;
  const owners = { segno: measure.segno, coda: measure.coda, fine: measure.fine, jump: measure.jump };
  for (const key of ["segno", "coda", "fine", "jump"] as const) {
    const text = raw[key];
    if (!text) continue;
    const owner = owners[key];
    if (!owner) throw new Error(`markerText.${key} requires a ${key} on the same measure.`);
    owner.text = parseMarkerText(text, key);
  }
}

function parseCoda(raw: RawCoda): Coda {
  const coda: Coda = {
    location: parseRhythmicPosition(raw.location),
  };
  if (raw.glyph) coda.glyph = raw.glyph;
  if (raw.color) coda.color = raw.color;
  return coda;
}

function rejectRetiredNavigationExtensions(raw: RawMeasureGlobal): void {
  const viritura = raw._x?.["viritura"] as Record<string, unknown> | undefined;
  const retired = ["coda", "jump"].filter((key) => key in (viritura ?? {}));
  if (retired.length > 0) {
    throw new Error(
      `Retired Viritura navigation extension${retired.length > 1 ? "s" : ""} ${retired
        .map((key) => `_x.viritura.${key}`)
        .join(", ")} are not supported; use native MNX v46 coda and jump fields.`,
    );
  }
}

/** Gradual tempo (rit./accel.) is a Viritura vendor extension (no MNX schema). */
function parseGradualTempo(raw: RawGradualTempo): GradualTempo {
  if (!validateGradualTempo(raw)) {
    throw new Error("Invalid tempo ramp: provide positive tempo targets, one target mode, and a supported curve.");
  }
  const gt: GradualTempo = {
    position: parseRhythmicPosition(raw.position),
    end: parseMeasureRhythmicPosition(raw.end),
    ...(raw.endBpm !== undefined ? { endBpm: raw.endBpm } : { endRatio: raw.endRatio! }),
  };
  if (raw.startBpm !== undefined) gt.startBpm = raw.startBpm;
  if (raw.kind) gt.kind = raw.kind;
  if (raw.curve) gt.curve = raw.curve;
  if (raw.systemTextId) gt.systemTextId = raw.systemTextId;
  return gt;
}

// ═══════════════════════════════════════════
// Simple types
// ═══════════════════════════════════════════

function parseTimeSignature(raw: RawTime): TimeSignature {
  const ts: TimeSignature = {
    count: raw.count ?? 4,
    unit: raw.unit ?? 4,
  };
  if (raw.display === "common" || raw.display === "cut") {
    ts.display = raw.display;
  }
  const viritura = raw._x?.["viritura"] as RawTimeExtensions | undefined;
  if (viritura?.beatStructure) ts.beatStructure = [...viritura.beatStructure];
  if (viritura?.groupingDisplay) ts.groupingDisplay = viritura.groupingDisplay;
  if (viritura?.display === "note") ts.display = "note";
  return ts;
}

function parseKeySignature(raw: RawKey): KeySignature {
  const key: KeySignature = {
    fifths: raw.fifths ?? 0,
  };
  if (raw.color) key.color = raw.color;
  const viritura = raw._x?.["viritura"] as VendorObj | undefined;
  if (viritura?.["atonal"]) key.atonal = true;
  return key;
}

function parseBarline(raw: RawBarline): Barline {
  return {
    type: (raw.type as BarlineType) ?? "regular",
  };
}
