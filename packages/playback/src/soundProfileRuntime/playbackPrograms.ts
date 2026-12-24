import { requireSf2Sound, type ResolvedPlaybackPart } from "./resolvePartSounds";

/** Each playback part's primary SoundFont program, by playback part index. */
export function resolvePlaybackPrograms(parts: readonly ResolvedPlaybackPart[]): number[] {
  return parts.map((part) => requireSf2Sound(part.part.name, part.sf2).primary.program);
}
