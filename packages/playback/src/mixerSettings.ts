import { reverbPresetWetLevel, type ISampler, type SpatialNode, type SpatialPosition } from "@viritura/audio";
import type { AudioExportSettings, MasterFxSettings } from "./audioExport";
import { clampRoomReflectionLevel } from "./roomReflections";
import type { VstTransport } from "./vstTransport";

/** User intent outlives the disposable audio graph. */
export interface MixerSettings {
  nativeGains: Map<number, number>;
  positions: Map<number, SpatialPosition>;
  ensembleEnabled: Map<number, boolean>;
  layerPans: Map<number, Map<number, number>>;
  metronomeVolume: number;
  airEQGain: number;
  limiterThreshold: number;
  limiterRatio: number;
  reverbPreset: string;
  reverbWet: number | undefined;
  roomReflectionLevel: number;
}

export function createMixerSettings(): MixerSettings {
  return {
    nativeGains: new Map(),
    positions: new Map(),
    ensembleEnabled: new Map(),
    layerPans: new Map(),
    metronomeVolume: 1,
    airEQGain: 0,
    limiterThreshold: -8,
    limiterRatio: 12,
    reverbPreset: "musikvereinsaal",
    reverbWet: undefined,
    roomReflectionLevel: 1,
  };
}

/** Snapshot the playback stage, room, and master bus for offline audio export. */
export function audioExportSettings(
  settings: MixerSettings,
  listener: SpatialPosition,
  partCount: number,
): AudioExportSettings {
  const parts = Array.from({ length: partCount }, (_, index) => index);
  const fx = masterFxSettings(settings);
  return {
    stage: {
      listener: { ...listener },
      positions: parts.map((index) => {
        const position = settings.positions.get(index);
        return position ? { ...position } : null;
      }),
      layerPans: parts.map((index) => {
        const pans = settings.layerPans.get(index);
        if (!pans?.size) return null;
        const layers: (number | null)[] = Array.from({ length: Math.max(...pans.keys()) + 1 }, () => null);
        for (const [layer, pan] of pans) layers[layer] = pan;
        return layers;
      }),
    },
    reverbPresetId: fx.reverbPresetId,
    reverbWet: fx.reverbWet,
    airEqGainDb: fx.airEqGainDb,
    limiterThresholdDb: fx.limiterThresholdDb,
    limiterRatio: fx.limiterRatio,
  };
}

/** The master bus as the engine currently applies it, with the preset's default wet level resolved. */
export function masterFxSettings(settings: MixerSettings): MasterFxSettings {
  return {
    reverbPresetId: settings.reverbPreset,
    reverbWet: settings.reverbWet ?? reverbPresetWetLevel(settings.reverbPreset),
    airEqGainDb: settings.airEQGain,
    limiterThresholdDb: settings.limiterThreshold,
    limiterRatio: settings.limiterRatio,
    roomReflectionLevel: clampRoomReflectionLevel(settings.roomReflectionLevel),
  };
}

interface LayerControls {
  setLayerEnabled?(index: number, enabled: boolean): void;
  setLayerPan?(index: number, pan: number): void;
}

export function setEnsembleLayersEnabled(sampler: ISampler, enabled: boolean): void {
  const controls = sampler as ISampler & LayerControls;
  controls.setLayerEnabled?.(0, enabled);
  controls.setLayerEnabled?.(1, enabled);
}

export function applySamplerSettings(
  partIndex: number,
  sampler: ISampler,
  spatial: SpatialNode | undefined,
  settings: MixerSettings,
): void {
  const position = settings.positions.get(partIndex);
  if (position) spatial?.setPosition(position.x, position.y);
  const controls = sampler as ISampler & LayerControls;
  const enabled = settings.ensembleEnabled.get(partIndex);
  if (enabled !== undefined) setEnsembleLayersEnabled(sampler, enabled);
  for (const [layer, pan] of settings.layerPans.get(partIndex) ?? []) {
    controls.setLayerPan?.(layer, pan);
  }
}

/** Await mixer writes before starting native audio, including after a reload. */
export async function applyNativeMixer(
  transport: VstTransport,
  partCount: number,
  mix: {
    gains: ReadonlyMap<number, number>;
    pans: ReadonlyMap<number, number>;
    mutedParts: ReadonlySet<number>;
  },
): Promise<void> {
  await Promise.all([
    transport.setMutedParts(mix.mutedParts),
    ...orderedPartControls(partCount, mix.gains, 1).map(([part, gain]) => transport.setPartGain(part, gain)),
    ...orderedPartControls(partCount, mix.pans, 0).map(([part, pan]) => transport.setPartPan?.(part, pan)),
  ]);
}

function orderedPartControls(
  partCount: number,
  values: ReadonlyMap<number, number>,
  fallback: number,
): Array<[number, number]> {
  // Shared multitimbral slots have one output strip. Replaying defaults first,
  // then saved edits in their original order, preserves its last live controls.
  const controls: Array<[number, number]> = [];
  for (let part = 0; part < partCount; part++) {
    if (!values.has(part)) controls.push([part, fallback]);
  }
  for (const [part, value] of values) {
    if (part >= 0 && part < partCount) controls.push([part, value]);
  }
  return controls;
}
