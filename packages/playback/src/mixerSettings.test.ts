import { describe, expect, it, vi } from "vitest";
import type { ISampler } from "@viritura/audio";
import { applySamplerSettings, createMixerSettings, setEnsembleLayersEnabled } from "./mixerSettings";

function makeSampler(): ISampler & { setLayerEnabled: ReturnType<typeof vi.fn> } {
  return {
    noteOn: vi.fn(),
    noteOff: vi.fn(),
    allNotesOff: vi.fn(),
    setLayerEnabled: vi.fn(),
  };
}

describe("ensemble layer settings", () => {
  it("applies the same enabled state to both ensemble layers", () => {
    const sampler = makeSampler();

    setEnsembleLayersEnabled(sampler, false);

    expect(sampler.setLayerEnabled.mock.calls).toEqual([
      [0, false],
      [1, false],
    ]);
  });

  it("reapplies the saved ensemble state when sampler settings are restored", () => {
    const sampler = makeSampler();
    const settings = createMixerSettings();
    settings.ensembleEnabled.set(2, true);

    applySamplerSettings(2, sampler, undefined, settings);

    expect(sampler.setLayerEnabled.mock.calls).toEqual([
      [0, true],
      [1, true],
    ]);
  });
});
