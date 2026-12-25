import type { Severity } from "./report";

type CatalogLevel = Severity | "off";

export interface RuleInfo {
  id: string;
  description?: string;
  defaultLevel: CatalogLevel;
  /** Project level after presets and the project's `rules`. */
  level: CatalogLevel;
  levelSource: "default" | "preset" | "config";
  preset?: string;
  fixable: boolean;
  partOverrides: { partId: string; level: CatalogLevel }[];
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isLevel(value: unknown): value is CatalogLevel {
  return value === "error" || value === "warning" || value === "info" || value === "off";
}

function isRuleInfo(value: unknown): value is RuleInfo {
  return (
    isRecord(value) &&
    typeof value.id === "string" &&
    (value.description === undefined || typeof value.description === "string") &&
    isLevel(value.defaultLevel) &&
    isLevel(value.level) &&
    (value.levelSource === "default" || value.levelSource === "preset" || value.levelSource === "config") &&
    (value.preset === undefined || typeof value.preset === "string") &&
    typeof value.fixable === "boolean" &&
    Array.isArray(value.partOverrides) &&
    value.partOverrides.every((part) => isRecord(part) && typeof part.partId === "string" && isLevel(part.level))
  );
}

/** Parses Scorelint's `describeRules` output (`kind: "scorelint-rules"`). */
export function parseRuleCatalog(json: string): RuleInfo[] {
  const value: unknown = JSON.parse(json);
  if (
    !isRecord(value) ||
    value.schemaVersion !== 1 ||
    value.kind !== "scorelint-rules" ||
    !Array.isArray(value.rules) ||
    !value.rules.every(isRuleInfo)
  ) {
    throw new Error("Scorelint returned an invalid rule catalog.");
  }
  return value.rules;
}
