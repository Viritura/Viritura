import type { Part } from "@viritura/core";

/** Stable namespace for a part's kit sound IDs. Part IDs survive reordering,
 *  insertion, and deletion, unlike positional part indices. */
export function kitSoundScope(part: Pick<Part, "id"> | undefined, partIndex: number): string {
  return part?.id ? part.id : `p${partIndex}`;
}

/** Sound IDs referenced by kit components of every part except `partIndex`. */
export function kitSoundIdsOfOtherParts(parts: readonly Part[], partIndex: number): Set<string> {
  const ids = new Set<string>();
  parts.forEach((part, index) => {
    if (index === partIndex) return;
    for (const component of Object.values(part.kit ?? {})) {
      if (component.sound) ids.add(component.sound);
    }
  });
  return ids;
}

/** Mint a `snd-<scope>-<component>` ID that is not in `taken`, then reserve it. */
export function allocateKitSoundId(scope: string, componentId: string, taken: Set<string>): string {
  const base = `snd-${scope}-${componentId}`;
  let id = base;
  for (let n = 2; taken.has(id); n++) id = `${base}-${n}`;
  taken.add(id);
  return id;
}
