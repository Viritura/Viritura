import { requireSf2Sound, type ResolvedPlaybackPart } from "./resolvePartSounds";

export function resolvePlaybackPrograms(parts: readonly ResolvedPlaybackPart[]): {
  partPrograms: number[];
  instrumentPrograms: Map<number, Map<string, number>>;
} {
  const partPrograms = parts.map((part) => requireSf2Sound(part.part.name, part.sf2).primary.program);
  const instrumentPrograms = new Map(
    parts.map((part) => [
      part.index,
      new Map(
        (part.instruments ?? []).map(({ key, resolved }) => [
          key,
          requireSf2Sound(resolved.part.name, resolved.sf2).primary.program,
        ]),
      ),
    ]),
  );
  return { partPrograms, instrumentPrograms };
}
