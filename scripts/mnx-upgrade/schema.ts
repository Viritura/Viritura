import { canonicalJson, isJsonObject, type JsonObject, type JsonValue } from "../mnx-schema-provenance";

type Schema = JsonObject | boolean;

interface ValueChanges {
  path: string;
  added: JsonValue[];
  removed: JsonValue[];
}

export function schemaMap(value: JsonValue | undefined): Record<string, Schema> {
  return Object.fromEntries(
    Object.entries(isJsonObject(value) ? value : {}).filter(
      (entry): entry is [string, Schema] => isJsonObject(entry[1]) || typeof entry[1] === "boolean",
    ),
  );
}

const mapKeywords = ["$defs", "properties", "patternProperties", "dependentSchemas"];
const arrayKeywords = ["allOf", "anyOf", "oneOf", "prefixItems"];
const singleKeywords = [
  "items",
  "additionalProperties",
  "unevaluatedProperties",
  "unevaluatedItems",
  "propertyNames",
  "contains",
  "not",
  "if",
  "then",
  "else",
];

function escapePointer(name: string): string {
  return name.replaceAll("~", "~0").replaceAll("/", "~1");
}

export function schemaNodes(schema: JsonObject): Map<string, Schema> {
  const nodes = new Map<string, Schema>();
  const visit = (node: JsonValue | undefined, path: string): void => {
    if (!isJsonObject(node) && typeof node !== "boolean") return;
    nodes.set(path, node);
    if (typeof node === "boolean") return;
    for (const keyword of mapKeywords) {
      for (const [name, child] of Object.entries(schemaMap(node[keyword]))) {
        visit(child, `${path}/${keyword}/${escapePointer(name)}`);
      }
    }
    for (const keyword of arrayKeywords) {
      const children = node[keyword];
      if (Array.isArray(children)) children.forEach((child, i) => visit(child, `${path}/${keyword}/${i}`));
    }
    for (const keyword of singleKeywords) visit(node[keyword], `${path}/${keyword}`);
  };
  visit(schema, "#");
  return nodes;
}

function typeShape(schema: Schema): JsonValue {
  if (typeof schema === "boolean") return schema;
  const shape: JsonObject = {};
  for (const key of ["type", "$ref", "$dynamicRef"]) {
    const value = schema[key];
    if (value !== undefined) shape[key] = Array.isArray(value) ? [...value].sort() : value;
  }
  for (const key of ["allOf", "anyOf", "oneOf", "prefixItems"]) {
    const value = schema[key];
    if (!Array.isArray(value)) continue;
    const types = value.filter((child) => isJsonObject(child) || typeof child === "boolean").map(typeShape);
    shape[key] = key === "prefixItems" ? types : types.sort((a, b) => canonicalJson(a).localeCompare(canonicalJson(b)));
  }
  const items = schema["items"];
  if (isJsonObject(items) || typeof items === "boolean") shape["items"] = typeShape(items);
  return shape;
}

function difference<T>(before: ReadonlySet<T>, after: ReadonlySet<T>): T[] {
  return [...before].filter((value) => !after.has(value)).sort();
}

function values(node: Schema, keyword: string): JsonValue[] {
  const list = typeof node === "boolean" ? undefined : node[keyword];
  return Array.isArray(list) ? list : [];
}

function removedValues(before: JsonValue[], after: JsonValue[]): JsonValue[] {
  const kept = new Set(after.map(canonicalJson));
  const removed = new Map(before.map((value) => [canonicalJson(value), value]));
  for (const key of kept) removed.delete(key);
  return [...removed].sort(([a], [b]) => a.localeCompare(b)).map(([, value]) => value);
}

function renameCandidates(
  before: Record<string, Schema>,
  after: Record<string, Schema>,
  removed: string[],
  added: string[],
) {
  const fingerprints = (node: Schema) => {
    if (typeof node === "boolean") return [];
    return Object.entries(schemaMap(node["properties"])).map(
      ([key, property]) => `${key}:${canonicalJson(typeShape(property))}`,
    );
  };
  return removed.flatMap((from) => {
    const previous = before[from];
    if (previous === undefined) return [];
    const prior = new Set(fingerprints(previous));
    return added.flatMap((to) => {
      const next = after[to];
      if (next === undefined) return [];
      const current = new Set(fingerprints(next));
      const overlap = [...prior].filter((item) => current.has(item)).length;
      const union = new Set([...prior, ...current]).size;
      return canonicalJson(previous) === canonicalJson(next) ||
        (overlap > 0 && (overlap === union || (overlap >= 2 && overlap / union >= 0.6)))
        ? [{ from, to }]
        : [];
    });
  });
}

export function diffSchemas(before: JsonObject, after: JsonObject) {
  const oldNodes = schemaNodes(before);
  const newNodes = schemaNodes(after);
  const definitions = [];
  const properties = [];
  const retyped = [];
  const enums: ValueChanges[] = [];
  const required: ValueChanges[] = [];
  for (const [path, oldNode] of oldNodes) {
    const newNode = newNodes.get(path);
    if (newNode === undefined) continue;
    for (const keyword of ["$defs", "properties"] as const) {
      const oldMap = schemaMap(typeof oldNode === "boolean" ? undefined : oldNode[keyword]);
      const newMap = schemaMap(typeof newNode === "boolean" ? undefined : newNode[keyword]);
      const oldNames = new Set(Object.keys(oldMap));
      const newNames = new Set(Object.keys(newMap));
      const removed = difference(oldNames, newNames);
      const added = difference(newNames, oldNames);
      if (keyword === "$defs" && (removed.length || added.length)) {
        definitions.push({ path, added, removed, renameCandidates: renameCandidates(oldMap, newMap, removed, added) });
      }
      if (keyword === "properties" && (removed.length || added.length)) properties.push({ path, added, removed });
    }
    for (const [keyword, changes] of [
      ["enum", enums],
      ["required", required],
    ] as const) {
      const oldValues = values(oldNode, keyword);
      const newValues = values(newNode, keyword);
      const added = removedValues(newValues, oldValues);
      const removed = removedValues(oldValues, newValues);
      if (added.length || removed.length) changes.push({ path, added, removed });
    }
    if (/\/properties\/[^/]+$/.test(path)) {
      const oldType = typeShape(oldNode);
      const newType = typeShape(newNode);
      if (canonicalJson(oldType) !== canonicalJson(newType)) retyped.push({ path, before: oldType, after: newType });
    }
  }
  return { definitions, properties, retyped, enums, required };
}
