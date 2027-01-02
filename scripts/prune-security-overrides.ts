#!/usr/bin/env node
/**
 * Removes security overrides that no longer fix anything. For each override
 * with advisories in security-overrides.json, one at a time:
 *
 * 1. Drop it and re-resolve with `pnpm install --lockfile-only`.
 * 2. If the lockfile is unchanged, the override no longer applies: remove it.
 * 3. Otherwise run `pnpm audit`. If nothing reports the overridden package,
 *    its dependents now resolve fixed versions: remove it.
 * 4. Otherwise restore the override and the lockfile.
 *
 * Writes the result to package.json, pnpm-lock.yaml and
 * security-overrides.json, and prints a Markdown summary. Run monthly by
 * .github/workflows/security-overrides.yml; see docs/setup/dependency-overrides.md.
 */
import { spawnSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { overridePackage, packageJsonPath, readRecords, recordPath, repoRoot } from "./security-overrides/record";

interface AuditReport {
  advisories?: Record<string, { module_name: string; github_advisory_id: string }>;
}

interface Outcome {
  selector: string;
  removed: boolean;
  detail: string;
}

const lockPath = resolve(repoRoot, "pnpm-lock.yaml");

/** The lockfile without its copy of the override list, which always changes when an override is dropped. */
function resolvedLockfile(): string {
  return readFileSync(lockPath, "utf8").replace(/^overrides:\n(?: {2}.*\n)*\n?/m, "");
}

function pnpm(args: readonly string[]): { status: number | null; stdout: string } {
  const result = spawnSync("pnpm", args, {
    cwd: repoRoot,
    encoding: "utf8",
    maxBuffer: 1 << 28,
    shell: process.platform === "win32",
    stdio: ["ignore", "pipe", "inherit"],
  });
  return { status: result.status, stdout: result.stdout };
}

/** Advisory IDs `pnpm audit` reports for `name`, or undefined when the audit itself failed. */
function auditedAdvisories(name: string): string[] | undefined {
  try {
    const report = JSON.parse(pnpm(["audit", "--json"]).stdout) as AuditReport;
    return Object.values(report.advisories ?? {})
      .filter((advisory) => advisory.module_name === name)
      .map((advisory) => advisory.github_advisory_id);
  } catch {
    return undefined;
  }
}

const pkg = JSON.parse(readFileSync(packageJsonPath, "utf8")) as { pnpm: { overrides: Record<string, string> } };
const originalOverrides = Object.entries(pkg.pnpm.overrides);
const records = readRecords();
const active = new Set(originalOverrides.map(([selector]) => selector));

function writeOverrides(): void {
  pkg.pnpm.overrides = Object.fromEntries(originalOverrides.filter(([selector]) => active.has(selector)));
  writeFileSync(packageJsonPath, `${JSON.stringify(pkg, null, 2)}\n`);
}

function evaluate(name: string, resolvedBefore: string): { removable: boolean; detail: string } {
  if (pnpm(["install", "--lockfile-only", "--ignore-scripts"]).status !== 0) {
    return { removable: false, detail: "kept: pnpm could not resolve the dependencies without it" };
  }
  if (resolvedLockfile() === resolvedBefore) {
    return { removable: true, detail: "removed: it no longer changes any resolved version" };
  }
  const found = auditedAdvisories(name);
  if (found === undefined) return { removable: false, detail: "kept: pnpm audit failed" };
  if (found.length === 0) return { removable: true, detail: `removed: dependents now resolve a fixed ${name}` };
  return { removable: false, detail: `kept: still needed for ${[...new Set(found)].sort().join(", ")}` };
}

const outcomes: Outcome[] = [];
for (const [selector, record] of Object.entries(records.overrides)) {
  const name = overridePackage(selector);
  if (record.advisories.length === 0 || !name || !active.has(selector)) continue;
  console.error(`Checking ${selector}`);
  const lockBefore = readFileSync(lockPath, "utf8");
  const resolvedBefore = resolvedLockfile();
  active.delete(selector);
  writeOverrides();
  const { removable, detail } = evaluate(name, resolvedBefore);
  if (removable) {
    delete records.overrides[selector];
  } else {
    active.add(selector);
    writeOverrides();
    writeFileSync(lockPath, lockBefore);
  }
  outcomes.push({ selector, removed: removable, detail });
}

const removed = outcomes.filter((outcome) => outcome.removed);
if (removed.length > 0) {
  writeFileSync(recordPath, `${JSON.stringify(records, null, 2)}\n`);
  pnpm(["exec", "prettier", "--write", recordPath, packageJsonPath]);
}

console.log(
  [
    removed.length === 0
      ? "Every security override is still needed."
      : `Removed ${removed.length === 1 ? "1 security override that no longer fixes" : `${removed.length} security overrides that no longer fix`} anything.`,
    "",
    "| Override | Result |",
    "| --- | --- |",
    ...outcomes.map((outcome) => `| \`${outcome.selector}\` | ${outcome.detail} |`),
  ].join("\n"),
);
