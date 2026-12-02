import { resolvePartDisplayNames, type Part, type PartDisplayInfo } from "@viritura/core";

export function buildPartDisplayMap(
  parts: readonly Pick<Part, "id" | "name" | "shortName" | "transposition">[],
): Map<string, PartDisplayInfo> {
  const map = new Map<string, PartDisplayInfo>();
  const infos = resolvePartDisplayNames(parts);
  for (let i = 0; i < parts.length; i++) {
    const partId = parts[i]!.id;
    if (partId) map.set(partId, infos[i]!);
  }
  return map;
}
