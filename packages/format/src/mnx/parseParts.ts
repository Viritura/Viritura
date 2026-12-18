// MNX Parser — parseParts (split from parser.ts)
//
// Schema-defined inputs (Part, PartMeasure, Kit, KitComponent, Beam,
// Arpeggio, NonArpeggio, PositionedClef) now consume the generated
// Raw* types. The vendor-extension blocks under `_x.viritura` (pedal,
// pedal, chordSymbol, condensingOverride, transposition,
// part identity) are still narrowed with `as Record<string, unknown>`
// because the schema deliberately leaves vendor dicts opaque.

import type {
  PartMeasure,
  Beam,
  PartMeasureArpeggio,
  NonArpeggio,
  MeasureRepeat,
  MeasureRepeatCounter,
  StaffMeter,
  StaffMeterChange,
  InstrumentChange,
  InstrumentDefinition,
  HarpPedalSetting,
  Transposition,
} from "@viritura/core";
import type { Part } from "@viritura/core";
import type { PositionedClef, Clef } from "@viritura/core";
import type { ClefSign, KitComponent } from "@viritura/core";

import type {
  Part as RawPart,
  PartMeasure as RawPartMeasure,
  Kit as RawKit,
  KitComponent as RawKitComponent,
  Beam as RawBeam,
  Arpeggio as RawArpeggio,
  NonArpeggio as RawNonArpeggio,
  MeasureRepeat as RawMeasureRepeat,
  PositionedClef as RawPositionedClef,
  PositionedStaffConfig as RawPositionedStaffConfig,
  StaffConfig as RawStaffConfig,
  IdPair as RawIdPair,
  PartTransposition as RawPartTransposition,
} from "@viritura/core/raw";
import type {
  PartExtensions as RawPartExt,
  PartMeasureExtensions as RawPartMeasureExt,
  KitComponentExtensions as RawKitComponentExt,
  StaffMeterChange as RawStaffMeterChange,
  InstrumentChange as RawInstrumentChange,
  InstrumentDefinition as RawInstrumentDefinition,
  InstrumentTransposition as RawInstrumentTransposition,
} from "@viritura/core/raw-viritura";

import { parseDynamicGroup, parseOttava, parsePositionedText, parsePedal, parseRhythmicPosition } from "./parseGlobal";
import { parseSequences } from "./parseContent";

// ═══════════════════════════════════════════
// Parts
// ═══════════════════════════════════════════

export function parseParts(arr: RawPart[] | undefined, useLegacyKeyFlipDefault = false): Part[] {
  if (!arr) return [];
  return arr.map((part) => parsePart(part, useLegacyKeyFlipDefault));
}

function parsePart(raw: RawPart, useLegacyKeyFlipDefault: boolean): Part {
  const part: Part = {
    name: raw.name ?? "",
    measures: parsePartMeasures(raw.measures, useLegacyKeyFlipDefault),
  };
  if (raw.id) part.id = raw.id;
  if (raw.shortName !== undefined) part.shortName = raw.shortName;
  if (raw.staves !== undefined) part.staves = raw.staves;
  if (raw.transposition) part.transposition = parseTransposition(raw.transposition, useLegacyKeyFlipDefault);
  if (raw.kit) {
    part.kit = parseKit(raw.kit);
  }
  // _x.viritura vendor extensions (instrument identity + spatial placement)
  const viritura = raw._x?.["viritura"] as RawPartExt | undefined;
  if (viritura) {
    if (viritura.chordSymbolVisibility !== undefined) {
      part.chordSymbolVisibility = viritura.chordSymbolVisibility;
    }
    if (viritura.transpositionInName !== undefined) {
      part.transpositionInName = viritura.transpositionInName;
    }
    const ext: NonNullable<NonNullable<Part["_x"]>["viritura"]> = {};
    if (typeof viritura.instrumentId === "string") ext.instrumentId = viritura.instrumentId;
    if (typeof viritura.midiProgram === "number") ext.midiProgram = viritura.midiProgram;
    if (typeof viritura.solo === "boolean") ext.solo = viritura.solo;
    if (typeof viritura.family === "string") ext.family = viritura.family;
    const sp = viritura.spatial;
    if (sp && typeof sp.x === "number" && typeof sp.y === "number") {
      ext.spatial = { x: sp.x, y: sp.y };
    }
    if (viritura.instruments) {
      ext.instruments = Object.fromEntries(
        Object.entries(viritura.instruments).map(([key, instrument]) => [
          key,
          parseInstrumentDefinition(instrument, useLegacyKeyFlipDefault),
        ]),
      );
    }
    if (viritura.initialInstrument !== undefined) ext.initialInstrument = viritura.initialInstrument;
    if (Object.keys(ext).length > 0) {
      part._x = { viritura: ext };
    }
  }
  return part;
}

function parseTransposition(
  t: RawPartTransposition | RawInstrumentTransposition,
  useLegacyKeyFlipDefault: boolean,
): Transposition {
  const transposition: Transposition = {
    interval: {
      halfSteps: t.interval.halfSteps,
      staffDistance: t.interval.staffDistance,
    },
  };
  if (t.keyFifthsFlipAt !== undefined) {
    transposition.keyFifthsFlipAt = t.keyFifthsFlipAt;
  } else if (useLegacyKeyFlipDefault && 7 * t.interval.halfSteps !== 12 * t.interval.staffDistance) {
    transposition.keyFifthsFlipAt = 7;
  }
  if (t.prefersWrittenPitches !== undefined) transposition.prefersWrittenPitches = t.prefersWrittenPitches;
  return transposition;
}

function parseInstrumentDefinition(
  raw: RawInstrumentDefinition,
  useLegacyKeyFlipDefault: boolean,
): InstrumentDefinition {
  const instrument: InstrumentDefinition = { instrumentId: raw.instrumentId };
  if (raw.name !== undefined) instrument.name = raw.name;
  if (raw.shortName !== undefined) instrument.shortName = raw.shortName;
  if (raw.transposition) {
    instrument.transposition = parseTransposition(raw.transposition, useLegacyKeyFlipDefault);
  }
  if (raw.midiProgram !== undefined) instrument.midiProgram = raw.midiProgram;
  if (raw.solo !== undefined) instrument.solo = raw.solo;
  return instrument;
}

function parseInstrumentChange(raw: RawInstrumentChange, useLegacyKeyFlipDefault: boolean): InstrumentChange {
  const change: InstrumentChange = {};
  if (raw.position) change.position = parseRhythmicPosition(raw.position);
  if (raw.instrument !== undefined) change.instrument = raw.instrument;
  if (raw.transposition) change.transposition = parseTransposition(raw.transposition, useLegacyKeyFlipDefault);
  if (raw.instruction) {
    change.instruction = {};
    if (raw.instruction.text !== undefined) change.instruction.text = raw.instruction.text;
    if (raw.instruction.hidden !== undefined) change.instruction.hidden = raw.instruction.hidden;
  }
  if (raw.reminder) {
    change.reminder = {};
    if (raw.reminder.text !== undefined) change.reminder.text = raw.reminder.text;
    if (raw.reminder.hidden !== undefined) change.reminder.hidden = raw.reminder.hidden;
  }
  return change;
}

function parseKit(raw: RawKit): Record<string, KitComponent> {
  const result: Record<string, KitComponent> = {};
  for (const [id, value] of Object.entries(raw)) {
    result[id] = parseKitComponent(value);
  }
  return result;
}

function parseKitComponent(raw: RawKitComponent): KitComponent {
  const c: KitComponent = {
    staffPosition: raw.staffPosition ?? 0,
  };
  if (typeof raw.name === "string") c.name = raw.name;
  if (typeof raw.sound === "string") c.sound = raw.sound;
  const viritura = raw._x?.["viritura"] as RawKitComponentExt | undefined;
  if (raw.notehead) c.notehead = raw.notehead;
  if (typeof viritura?.drumKit === "number") {
    c.drumKit = viritura.drumKit;
  }
  return c;
}

function parsePartMeasures(arr: RawPartMeasure[] | undefined, useLegacyKeyFlipDefault: boolean): PartMeasure[] {
  if (!arr) return [];
  return arr.map((measure) => parsePartMeasure(measure, useLegacyKeyFlipDefault));
}

function parsePartMeasure(raw: RawPartMeasure, useLegacyKeyFlipDefault: boolean): PartMeasure {
  const pm: PartMeasure = {
    sequences: parseSequences(raw.sequences),
  };
  const clefs = parseClefs(raw.clefs);
  if (clefs !== undefined) pm.clefs = clefs;
  const staffConfigs = parseStaffConfigs(raw.staffConfigs);
  if (staffConfigs !== undefined) pm.staffConfigs = staffConfigs;
  if (raw.stringConfigs !== undefined) {
    pm.stringConfigs = structuredClone(raw.stringConfigs).map((setting) => ({
      ...setting,
      position: setting.position
        ? { ...setting.position, fraction: [...setting.position.fraction] as [number, number] }
        : undefined,
    }));
  }
  if (raw.beams) {
    pm.beams = raw.beams.map(parseBeam);
  }
  if (raw.arpeggios) {
    pm.arpeggios = raw.arpeggios.map(parseArpeggio);
  }
  if (raw.nonArpeggios) {
    pm.nonArpeggios = raw.nonArpeggios.map(parseNonArpeggio);
  }
  if (raw.dynamics) {
    pm.dynamics = raw.dynamics.map(parseDynamicGroup);
  }
  if (raw.ottavas) {
    pm.ottavas = raw.ottavas.map(parseOttava);
  }
  if (raw.measureRepeat) {
    pm.measureRepeat = parseMeasureRepeat(raw.measureRepeat);
  }
  if (raw.text?.length) pm.expressions = raw.text.map(parsePositionedText);

  // _x.viritura vendor extensions (none of these are in the MNX schema)
  const viritura = raw._x?.["viritura"] as RawPartMeasureExt | undefined;
  if (viritura) parsePartMeasureVendorExt(pm, viritura, useLegacyKeyFlipDefault);
  return pm;
}

function parsePartMeasureVendorExt(pm: PartMeasure, viritura: RawPartMeasureExt, useLegacyKeyFlipDefault: boolean) {
  if (viritura.pedals) {
    pm.pedals = viritura.pedals.map(parsePedal);
  }
  if (viritura.harpPedals?.length) {
    pm.harpPedals = viritura.harpPedals.map((setting): HarpPedalSetting => {
      const { manualOffset, ...rest } = setting;
      const offset: [number, number] | undefined = manualOffset ? [manualOffset[0]!, manualOffset[1]!] : undefined;
      return {
        ...rest,
        position: { fraction: [...parseRhythmicPosition(setting.position).fraction] },
        tuning: { ...setting.tuning },
        ...(offset ? { manualOffset: offset } : {}),
      };
    });
  }
  if (viritura.condensingOverride) {
    pm.condensingOverride = viritura.condensingOverride;
  }
  if (viritura.groupingDisplayOverrides && viritura.groupingDisplayOverrides.length > 0) {
    pm.groupingDisplayOverrides = viritura.groupingDisplayOverrides.map((override) => ({
      staff: override.staff,
      groupingDisplay: override.groupingDisplay,
    }));
  }
  if (viritura.staffMeters && viritura.staffMeters.length > 0) {
    pm.staffMeters = viritura.staffMeters.map(parseStaffMeterChange);
  }
  if (viritura.instrumentChanges && viritura.instrumentChanges.length > 0) {
    pm.instrumentChanges = viritura.instrumentChanges.map((change) =>
      parseInstrumentChange(change, useLegacyKeyFlipDefault),
    );
  }
  if (viritura.condensingLabels && viritura.condensingLabels.length > 0) {
    pm.condensingLabels = viritura.condensingLabels.map((label) => ({
      slot: label.slot,
      ...(label.text !== undefined ? { text: label.text } : {}),
      ...(label.hidden !== undefined ? { hidden: label.hidden } : {}),
    }));
  }
}

function parseStaffMeterChange(raw: RawStaffMeterChange): StaffMeterChange {
  if ("useGlobal" in raw) {
    return { staff: raw.staff, useGlobal: true };
  }
  const meter: StaffMeter = { count: raw.meter.count, unit: raw.meter.unit };
  if (raw.meter.beatStructure && raw.meter.beatStructure.length > 0) {
    meter.beatStructure = [...raw.meter.beatStructure];
  }
  return { staff: raw.staff, meter, synchronization: raw.synchronization };
}

function parseMeasureRepeat(raw: RawMeasureRepeat): MeasureRepeat {
  const measureRepeat: MeasureRepeat = { number: raw.number };
  if (raw.counter !== undefined) {
    const counter: MeasureRepeatCounter = { count: raw.counter.count };
    if (raw.counter.placement !== undefined) counter.placement = raw.counter.placement;
    measureRepeat.counter = counter;
  }
  if (raw.displayNumber !== undefined) measureRepeat.displayNumber = raw.displayNumber;
  if (raw.staffPosition !== undefined) measureRepeat.staffPosition = raw.staffPosition;
  return measureRepeat;
}

function parseArpeggio(raw: RawArpeggio): PartMeasureArpeggio {
  const arpeggio: PartMeasureArpeggio = {
    position: parseRhythmicPosition(raw.position),
    span: parseIdPair(raw.span),
  };
  if (raw.direction !== undefined) arpeggio.direction = raw.direction;
  if (raw.arrow !== undefined) arpeggio.arrow = raw.arrow;
  if (raw.id !== undefined) arpeggio.id = raw.id;
  return arpeggio;
}

function parseNonArpeggio(raw: RawNonArpeggio): NonArpeggio {
  const nonArpeggio: NonArpeggio = {
    position: parseRhythmicPosition(raw.position),
    span: parseIdPair(raw.span),
  };
  if (raw.id !== undefined) nonArpeggio.id = raw.id;
  return nonArpeggio;
}

function parseIdPair(raw: RawIdPair): { start: string; end: string } {
  return {
    start: raw.start,
    end: raw.end,
  };
}

// ═══════════════════════════════════════════
// Beams
// ═══════════════════════════════════════════

function parseBeam(raw: RawBeam): Beam {
  const beam: Beam = {
    events: raw.events,
  };
  if (raw.beams && raw.beams.length > 0) {
    // Inner beams are `beam-list` (recursive) — same shape as outer beams.
    beam.beams = raw.beams.map((b) => parseBeam(b as RawBeam));
  }
  if (raw.direction) {
    beam.direction = raw.direction;
  }
  return beam;
}

// ═══════════════════════════════════════════
// Clefs
// ═══════════════════════════════════════════

function parseClefs(arr: RawPositionedClef[] | undefined): PositionedClef[] | undefined {
  if (!arr || arr.length === 0) return undefined;
  return arr.map(parsePositionedClef);
}

function parsePositionedClef(raw: RawPositionedClef): PositionedClef {
  const rawClef = raw.clef;
  const clef: Clef = {
    sign: (rawClef.sign as ClefSign) ?? "G",
    staffPosition: rawClef.staffPosition ?? -2,
  };
  if (rawClef.color) clef.color = rawClef.color;
  if (rawClef.glyph) clef.glyph = rawClef.glyph;
  if (rawClef.octave !== undefined) clef.octave = rawClef.octave;
  if (rawClef.showOctave !== undefined) clef.showOctave = rawClef.showOctave;
  if (rawClef.hide !== undefined) clef.hide = rawClef.hide;

  const result: PositionedClef = { clef };

  if (raw.position) {
    if (raw.position.fraction) {
      result.position = { fraction: raw.position.fraction as [number, number] };
    }
  }

  if (raw.staff !== undefined) {
    result.staff = raw.staff;
  }

  return result;
}

function parseStaffConfigs(arr: RawPositionedStaffConfig[] | undefined): PartMeasure["staffConfigs"] | undefined {
  if (!arr || arr.length === 0) return undefined;
  return arr.map(parsePositionedStaffConfig);
}

function parsePositionedStaffConfig(raw: RawPositionedStaffConfig): NonNullable<PartMeasure["staffConfigs"]>[number] {
  const config: RawStaffConfig = { ...raw.config };
  const positioned: NonNullable<PartMeasure["staffConfigs"]>[number] = { config };
  if (raw.id !== undefined) positioned.id = raw.id;
  if (raw._c !== undefined) positioned._c = raw._c;
  if (raw._x !== undefined) positioned._x = raw._x;
  if (raw.position) positioned.position = parseRhythmicPosition(raw.position);
  if (raw.staff !== undefined) positioned.staff = raw.staff;
  return positioned;
}
