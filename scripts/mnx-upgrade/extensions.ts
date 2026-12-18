import { isJsonObject, type JsonObject, type JsonValue } from "../mnx-schema-provenance";
import { schemaMap, schemaNodes } from "./schema";

export function extensionUsage(score: JsonValue, counts: Map<string, number>): void {
  if (Array.isArray(score)) {
    for (const item of score) extensionUsage(item, counts);
  } else if (isJsonObject(score)) {
    const vendors = score["_x"];
    if (isJsonObject(vendors) && isJsonObject(vendors["viritura"])) {
      for (const key of Object.keys(vendors["viritura"])) counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    // Vendor data can contain MNX objects with their own extensions (e.g. tempos).
    for (const child of Object.values(score)) extensionUsage(child, counts);
  }
}

function words(name: string): string {
  return name
    .replaceAll(/([a-z0-9])([A-Z])/g, "$1 $2")
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .map((word) => (word.length >= 5 ? word.replace(/ies$/, "y").replace(/([^s])s$/, "$1") : word))
    .join(" ");
}

export function extensionRows(native: JsonObject, vendor: JsonObject, counts: Map<string, number>) {
  const declarations = new Map<string, string[]>();
  for (const [slot, definition] of Object.entries(schemaMap(vendor["$defs"]))) {
    if (typeof definition === "boolean" || !slot.endsWith("-extensions")) continue;
    for (const name of Object.keys(schemaMap(definition["properties"]))) {
      const slots = declarations.get(name) ?? [];
      slots.push(slot);
      declarations.set(name, slots);
    }
  }
  const candidates = [...schemaNodes(native).keys()].flatMap((path) => {
    const match = /\/(?:properties|\$defs)\/([^/]+)$/.exec(path);
    return match?.[1] ? [{ path, name: words(match[1]) }] : [];
  });
  const names = new Set([...declarations.keys(), ...counts.keys()]);
  return [...names].sort().map((name) => {
    const key = words(name);
    const related = candidates
      .filter(
        (candidate) =>
          candidate.name === key ||
          (Math.min(candidate.name.length, key.length) >= 4 &&
            (` ${candidate.name} `.includes(` ${key} `) || ` ${key} `.includes(` ${candidate.name} `))),
      )
      .sort((a, b) => Number(b.name === key) - Number(a.name === key) || a.path.localeCompare(b.path));
    return {
      name,
      count: counts.get(name) ?? 0,
      slots: declarations.get(name)?.sort() ?? [],
      candidates: related.map(({ path }) => path),
    };
  });
}
