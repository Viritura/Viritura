/**
 * Local counterpart of the Duplicate code PR workflow: lists the clones the
 * current checkout introduces relative to its merge base with a base ref.
 *
 * It mirrors CI by comparing with the merge base rather than the base ref's
 * tip, so commits that landed on the base branch after this branch forked
 * are not reported, and by listing only clones that touch a changed file.
 * Uncommitted and untracked files count as changed, so the report can be
 * checked before committing. Advisory, like CI: it never fails.
 *
 * Usage:
 *   node scripts/check-new-clones.ts [base-ref]   (default: origin/main)
 */
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { selectNewClones, type JscpdReport } from "./report-new-clones.ts";

function git(args: readonly string[]): string {
  const result = spawnSync("git", args, { encoding: "utf8" });
  if (result.status !== 0) {
    throw new Error(`git ${args.join(" ")} failed: ${result.stderr.trim()}`);
  }
  return result.stdout;
}

const lines = (output: string): string[] =>
  output
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);

function changedFilesSince(mergeBase: string): Set<string> {
  return new Set([
    ...lines(git(["diff", "--name-only", "--diff-filter=AMR", mergeBase])),
    ...lines(git(["ls-files", "--others", "--exclude-standard"])),
  ]);
}

function runJscpd(mergeBase: string, outputDir: string): JscpdReport {
  // Run jscpd's entry script with this Node binary so no shell is involved on Windows.
  const require = createRequire(import.meta.url);
  const packagePath = require.resolve("jscpd/package.json");
  const { bin } = JSON.parse(readFileSync(packagePath, "utf8")) as { bin: Record<string, string> };
  const result = spawnSync(
    process.execPath,
    [
      join(dirname(packagePath), bin.jscpd),
      ".",
      "--baseline-from-ref",
      mergeBase,
      "--reporters",
      "json",
      "--output",
      outputDir,
      "--silent",
    ],
    { encoding: "utf8", stdio: ["ignore", "ignore", "pipe"], maxBuffer: 256 * 1024 * 1024 },
  );
  // jscpd lists every clone on stderr; surface it only when the scan fails.
  if (result.status !== 0) {
    process.stderr.write(result.stderr ?? "");
    throw new Error(`jscpd exited with status ${result.status ?? "unknown"}`);
  }
  return JSON.parse(readFileSync(join(outputDir, "jscpd-report.json"), "utf8")) as JscpdReport;
}

function main(argv: readonly string[]): void {
  const baseRef = argv[0] ?? "origin/main";
  const mergeBase = git(["merge-base", baseRef, "HEAD"]).trim();
  const outputDir = mkdtempSync(join(tmpdir(), "viritura-jscpd-"));
  try {
    const clones = selectNewClones(runJscpd(mergeBase, outputDir), changedFilesSince(mergeBase), (path) =>
      readFileSync(path, "utf8"),
    );
    const base = `merge base ${mergeBase.slice(0, 7)} with ${baseRef}`;
    if (clones.length === 0) {
      console.log(`No new duplicated code relative to the ${base}.`);
      return;
    }
    console.log(`${clones.length} new duplicated block${clones.length === 1 ? "" : "s"} relative to the ${base}:`);
    for (const clone of clones) {
      console.log(
        `  ${clone.added.name}:${clone.added.start}-${clone.added.end} repeats ` +
          `${clone.existing.name}:${clone.existing.start}-${clone.existing.end} ` +
          `(${clone.kind}, ${clone.lines} lines, ${clone.tokens} tokens)`,
      );
    }
    console.log("See docs/setup/duplicate-code.md for how to act on each entry.");
  } finally {
    rmSync(outputDir, { recursive: true, force: true });
  }
}

main(process.argv.slice(2));
