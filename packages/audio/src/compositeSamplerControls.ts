import type { ISampler } from "./types";

interface CompositeSamplerControls {
  setPlaybackMuted?: (muted: boolean) => void;
  cancelScheduledNotes?: (fromAudioTime: number) => void;
}

export function createCompositeSamplerControls(samplers: readonly ISampler[]): CompositeSamplerControls {
  const controls: CompositeSamplerControls = {};
  if (samplers.every((sampler) => sampler.setPlaybackMuted)) {
    controls.setPlaybackMuted = (muted) => {
      for (const sampler of samplers) sampler.setPlaybackMuted?.(muted);
    };
  }
  if (samplers.every((sampler) => sampler.cancelScheduledNotes)) {
    controls.cancelScheduledNotes = (fromAudioTime) => {
      for (const sampler of samplers) sampler.cancelScheduledNotes?.(fromAudioTime);
    };
  }
  return controls;
}
