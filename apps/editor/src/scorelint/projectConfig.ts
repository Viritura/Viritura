import type { Severity } from "./report";

const FILE_NAME = "scorelint.json";

export type RuleLevel = Severity | "off" | "default";

export interface ProjectConfig {
  /** Exact file text, or null if the project does not define a config. */
  source: string | null;
  document: Record<string, unknown>;
  rules: Record<string, unknown>;
}

export const DEFAULT_CONFIG: ProjectConfig = { source: null, document: {}, rules: {} };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function isRuleLevel(value: unknown): value is RuleLevel {
  return value === "default" || value === "off" || value === "info" || value === "warning" || value === "error";
}

export function projectRuleLevel(config: ProjectConfig, ruleId: string): RuleLevel {
  const setting = Object.hasOwn(config.rules, ruleId) ? config.rules[ruleId] : undefined;
  const level = isRecord(setting) ? setting.level : setting;
  if (level === "warn") return "warning";
  return isRuleLevel(level) ? level : "default";
}

export function parseProjectConfig(source: string | null): ProjectConfig {
  if (source === null) return DEFAULT_CONFIG;
  const document: unknown = JSON.parse(source);
  if (!isRecord(document) || (document.rules !== undefined && !isRecord(document.rules))) {
    throw new Error("Expected a JSON object with an optional rules object.");
  }
  const rules = document.rules ?? {};
  for (const [id, setting] of Object.entries(rules)) {
    const level = isRecord(setting) ? setting.level : setting;
    if (isRecord(setting) && (level === undefined || level === null)) continue;
    if (level !== "warn" && (level === "default" || !isRuleLevel(level))) {
      throw new Error(`Invalid level for rule "${id}".`);
    }
  }
  return { source, document, rules };
}

export function configuredRuleIds({ document, rules }: ProjectConfig): string[] {
  const parts = isRecord(document.parts) ? Object.values(document.parts) : [];
  const partRuleIds = parts.flatMap((part) => (isRecord(part) && isRecord(part.rules) ? Object.keys(part.rules) : []));
  const plugins = isRecord(document.plugins) ? Object.keys(document.plugins) : [];
  return [...Object.keys(rules), ...partRuleIds, ...plugins];
}

/** Part IDs whose `parts.<id>.rules` sets this rule. */
export function partOverrides({ document }: ProjectConfig, ruleId: string): string[] {
  if (!isRecord(document.parts)) return [];
  return Object.entries(document.parts).flatMap(([partId, part]) =>
    isRecord(part) && isRecord(part.rules) && Object.hasOwn(part.rules, ruleId) ? [partId] : [],
  );
}

export function runWithDefaultPresetFallback(configJson: string, run: (json: string) => string): string {
  try {
    return run(configJson);
  } catch (error) {
    // The pinned WASM predates `extends`. If it rejects the field, its
    // implicit defaults are equivalent to a sole explicit default parent.
    const message = error instanceof Error ? error.message : error;
    if (typeof message !== "string" || !message.startsWith("invalid configuration: unknown field `extends`,")) {
      throw error;
    }
    const { extends: parents, ...local } = parseProjectConfig(configJson).document;
    if (!Array.isArray(parents) || parents.length !== 1 || parents[0] !== "scorelint:default" || local.preset != null) {
      throw error;
    }
    return run(JSON.stringify(local));
  }
}

async function openConfig(folder: FileSystemDirectoryHandle): Promise<FileSystemFileHandle | null> {
  try {
    return await folder.getFileHandle(FILE_NAME);
  } catch (error) {
    if (error instanceof DOMException && error.name === "NotFoundError") return null;
    throw error;
  }
}

export async function readProjectConfig(folder: FileSystemDirectoryHandle): Promise<ProjectConfig> {
  const handle = await openConfig(folder);
  return parseProjectConfig(handle ? await (await handle.getFile()).text() : null);
}

export async function saveRuleLevel(
  folder: FileSystemDirectoryHandle,
  config: ProjectConfig,
  ruleId: string,
  level: RuleLevel,
): Promise<ProjectConfig> {
  const handle = await openConfig(folder);
  const diskSource = handle ? await (await handle.getFile()).text() : null;
  if (diskSource !== config.source) {
    throw new Error("The file changed on disk. Reload scorelint.json before editing it.");
  }

  const existing = Object.hasOwn(config.rules, ruleId) ? config.rules[ruleId] : undefined;
  let setting: unknown;
  if (isRecord(existing)) {
    const { level: _level, ...details } = existing;
    setting = level === "default" ? details : { ...details, level };
  } else if (level !== "default") {
    setting = level;
  }
  const rules = { ...config.rules, [ruleId]: setting };
  if (setting === undefined) delete rules[ruleId];
  const source = `${JSON.stringify({ ...config.document, rules }, null, 2)}\n`;
  const next = parseProjectConfig(source);
  const target = handle ?? (await folder.getFileHandle(FILE_NAME, { create: true }));
  const writable = await target.createWritable();
  await writable.write(source);
  await writable.close();
  return next;
}
