import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const repoRoot = fileURLToPath(new URL("../..", import.meta.url));
export const recordPath = resolve(repoRoot, "security-overrides.json");
export const packageJsonPath = resolve(repoRoot, "package.json");

export interface OverrideRecord {
  advisories: string[];
  added: string;
  reason: string;
}

export interface OverrideRecordFile {
  $comment?: string;
  overrides: Record<string, OverrideRecord>;
}

interface RootPackageJson {
  pnpm?: { overrides?: Record<string, string> };
}

// `name@range` or `@scope/name@range`; parent selectors (`a>b`) and bare names don't match.
const SCOPED_SELECTOR = /^((?:@[^/@\s]+\/)?[^@>\s]+)@(\S.*)$/;
const ADVISORY_ID = /^GHSA(-[a-z0-9]{4}){3}$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;

/** The package a `name@range` override selector applies to. */
export function overridePackage(selector: string): string | undefined {
  return SCOPED_SELECTOR.exec(selector)?.[1];
}

export function readRecords(path = recordPath): OverrideRecordFile {
  return JSON.parse(readFileSync(path, "utf8")) as OverrideRecordFile;
}

export function readOverrides(path = packageJsonPath): Record<string, string> {
  const pkg = JSON.parse(readFileSync(path, "utf8")) as RootPackageJson;
  return pkg.pnpm?.overrides ?? {};
}

/**
 * Every override needs a record. A security override (one with advisories)
 * must select only the vulnerable versions, so it stops applying once
 * dependents require a fixed release, and must target `^fixed`, so later
 * patch releases still resolve.
 */
export function findOverrideProblems(
  overrides: Readonly<Record<string, string>>,
  records: Readonly<Record<string, OverrideRecord>>,
): string[] {
  const problems: string[] = [];
  for (const selector of Object.keys(overrides)) {
    if (!(selector in records)) problems.push(`${selector}: not recorded in security-overrides.json`);
  }
  for (const [selector, record] of Object.entries(records)) {
    const target = overrides[selector];
    if (target === undefined) {
      problems.push(`${selector}: recorded but not in package.json pnpm.overrides`);
      continue;
    }
    if (!record.reason?.trim()) problems.push(`${selector}: needs a reason`);
    if (!DATE.test(record.added ?? "")) problems.push(`${selector}: "added" must be a YYYY-MM-DD date`);
    if (!Array.isArray(record.advisories)) {
      problems.push(`${selector}: "advisories" must be a list (empty for overrides that are not security fixes)`);
      continue;
    }
    if (record.advisories.length === 0) continue;
    for (const id of record.advisories) {
      if (!ADVISORY_ID.test(id)) problems.push(`${selector}: ${id} is not a GitHub advisory ID`);
    }
    if (!overridePackage(selector)) {
      problems.push(`${selector}: a security override must select the vulnerable versions, as name@range`);
    }
    if (!target.startsWith("^")) {
      problems.push(`${selector}: a security override must target ^<fixed version>, not ${target}`);
    }
  }
  return problems;
}
