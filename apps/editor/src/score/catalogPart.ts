import {
  noteheadFromEditorShape,
  type ClefSign,
  type KitComponent,
  type Part,
  type PositionedStaffConfig,
  type Sound,
} from "@viritura/core";
import type { CatalogInstrument, KitComponentDef } from "./InstrumentCatalog";
import { buildPartTransposition } from "./InstrumentCatalog";
import { allocateKitSoundId, kitSoundScope } from "./kitSoundIds";
import { defaultStringTuningPreset, hasDefaultStringTuning } from "./tablature";

export interface CatalogPartNames {
  name: string;
  shortName?: string;
}

export interface CatalogPartResult {
  part: Part;
  sounds: Record<string, Sound>;
}

/** Build the measure-start staff configuration supplied by the instrument catalog. */
function buildInitialStaffConfigs(instrument: CatalogInstrument): PositionedStaffConfig[] | undefined {
  const staves = instrument.staves ?? 1;
  const configs = Object.entries(instrument.staffLines ?? {})
    .map(([staffValue, lines]) => ({ staff: Number.parseInt(staffValue, 10), lines }))
    .filter(({ staff, lines }) => Number.isInteger(staff) && staff >= 1 && staff <= staves && lines >= 0)
    .sort((a, b) => a.staff - b.staff)
    .map(({ staff, lines }) => ({
      config: { lines },
      ...(staves > 1 ? { staff } : {}),
    }));
  return configs.length > 0 ? configs : undefined;
}

/** Resolve the percussion map represented by a catalog instrument. */
export function effectiveKitFor(
  instrument: CatalogInstrument,
  override?: readonly KitComponentDef[],
): readonly KitComponentDef[] | undefined {
  if (override) return override;
  if (instrument.kit && instrument.kit.length > 0) return instrument.kit;
  if (instrument.unpitchedDrum === undefined) return undefined;
  return [
    {
      id: "hit",
      name: instrument.baseName ?? instrument.name,
      midiNumber: instrument.unpitchedDrum,
      staffPosition: 0,
      ...(instrument.unpitchedDrumNotehead ? { notehead: instrument.unpitchedDrumNotehead } : {}),
    },
  ];
}

/** Names persisted to MNX. Catalog-derived names exclude display-only transposition and numbering. */
export function persistedPartNames(
  instrument: CatalogInstrument,
  names: CatalogPartNames,
  overrides: { name?: boolean; shortName?: boolean } = {},
) {
  return {
    name: overrides.name ? names.name : (instrument.baseName ?? instrument.name),
    shortName: overrides.shortName ? names.shortName : (instrument.baseShortName ?? instrument.shortName),
  };
}

/**
 * Build empty full-measure-rest measures for a new part. Bar 1 carries the
 * catalog instrument's clefs, staff configuration and, for fretted
 * instruments, standard string tuning; without an instrument
 * the part gets a single staff and no initial clef.
 */
export function buildEmptyMeasures(instrument: CatalogInstrument | undefined, measureCount: number): Part["measures"] {
  const staves = instrument?.staves ?? 1;
  return Array.from({ length: measureCount }, (_, measureIndex) => {
    const measure: Part["measures"][number] = {
      sequences: Array.from({ length: staves }, (_, staffIndex) => ({
        content: [],
        fullMeasure: { visualDuration: { base: "whole" as const } },
        ...(staves > 1 ? { staff: staffIndex + 1 } : {}),
      })),
    };
    if (measureIndex === 0 && instrument) {
      measure.clefs = Array.from({ length: staves }, (_, staffIndex) => {
        const staff = staffIndex + 1;
        const definition = instrument.clefs[staff];
        if (!definition) return null;
        return {
          clef: {
            sign: definition.sign as ClefSign,
            staffPosition: definition.staffPosition,
            ...(definition.glyph ? { glyph: definition.glyph } : {}),
            ...(definition.octave ? { octave: definition.octave } : {}),
          },
          ...(staves > 1 ? { staff } : {}),
        };
      }).filter((clef): clef is NonNullable<typeof clef> => clef !== null);
      measure.staffConfigs = buildInitialStaffConfigs(instrument);
      if (hasDefaultStringTuning(instrument.id)) {
        const { strings } = defaultStringTuningPreset(instrument.id);
        measure.stringConfigs = [{ config: { strings: strings.map((pitch) => ({ pitch: { ...pitch } })) } }];
      }
    }
    return measure;
  });
}

function attachKit(
  part: Part,
  instrument: CatalogInstrument,
  partIndex: number,
  override?: readonly KitComponentDef[],
  reservedSoundIds: ReadonlySet<string> = new Set(),
): Record<string, Sound> {
  const definition = effectiveKitFor(instrument, override);
  if (!definition || definition.length === 0) return {};

  const kit: Record<string, KitComponent> = {};
  const sounds: Record<string, Sound> = {};
  const takenSoundIds = new Set(reservedSoundIds);
  const scope = kitSoundScope(part, partIndex);
  for (const component of definition) {
    const soundId = allocateKitSoundId(scope, component.id, takenSoundIds);
    kit[component.id] = {
      name: component.name,
      sound: soundId,
      staffPosition: component.staffPosition,
      ...(component.notehead && component.notehead !== "normal"
        ? { notehead: noteheadFromEditorShape(component.notehead) }
        : {}),
      ...(component.drumKit !== undefined ? { drumKit: component.drumKit } : {}),
    };
    sounds[soundId] = { midiNumber: component.midiNumber, name: component.name };
  }
  part.kit = kit;
  return sounds;
}

/** Create a catalog-backed empty MNX part and any percussion sounds it references.
 *  Reserved sound IDs are avoided so merging the result cannot repoint another
 *  part's kit.
 */
export function createCatalogPart(
  instrument: CatalogInstrument,
  partId: string,
  names: CatalogPartNames,
  measureCount: number,
  partIndex: number,
  kitOverride?: readonly KitComponentDef[],
  reservedSoundIds: ReadonlySet<string> = new Set(),
): CatalogPartResult {
  const staves = instrument.staves ?? 1;
  const part: Part = {
    id: partId,
    name: names.name,
    ...(names.shortName ? { shortName: names.shortName } : {}),
    measures: buildEmptyMeasures(instrument, measureCount),
    ...(staves > 1 ? { staves } : {}),
    ...(instrument.transposition ? { transposition: buildPartTransposition(instrument.transposition) } : {}),
    _x: {
      viritura: {
        instrumentId: instrument.id,
        midiProgram: instrument.midiProgram,
        family: instrument.family,
      },
    },
  };
  const sounds = attachKit(part, instrument, partIndex, kitOverride, reservedSoundIds);
  return { part, sounds };
}
