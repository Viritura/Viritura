/**
 * Turns a jscpd JSON report produced with `--baseline-from-ref` into an
 * advisory pull-request comment listing only clones the PR introduced.
 *
 * The comment is written for both reviewers and coding agents: each entry
 * links the new copy to the existing code it repeats, and the guidance makes
 * clear that intentional duplication is an acceptable outcome.
 *
 * Usage:
 *   node scripts/report-new-clones.ts <jscpd-report.json> <changed-files.txt> <owner/repo> <head-sha>
 */
import { appendFileSync, readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

export const COMMENT_MARKER = "<!-- viritura:duplicate-code -->";
const MAX_LISTED_CLONES = 25;

interface CloneSide {
  name: string;
  start: number;
  end: number;
}

interface JscpdClone {
  format: string;
  kind?: string;
  lines: number;
  tokens: number;
  isNew?: boolean;
  firstFile: CloneSide;
  secondFile: CloneSide;
}

export interface JscpdReport {
  duplicates: JscpdClone[];
}

interface NewClone {
  added: CloneSide;
  existing: CloneSide;
  kind: string;
  lines: number;
  tokens: number;
}

interface CommentContext {
  repository: string;
  headSha: string;
}

const normalizePath = (path: string): string => path.replace(/\\/g, "/").replace(/^\.\//, "");

export function selectNewClones(report: JscpdReport, changedFiles: ReadonlySet<string>): NewClone[] {
  const clones: NewClone[] = [];
  for (const clone of report.duplicates) {
    if (!clone.isNew) continue;
    const first = { ...clone.firstFile, name: normalizePath(clone.firstFile.name) };
    const second = { ...clone.secondFile, name: normalizePath(clone.secondFile.name) };
    const firstChanged = changedFiles.has(first.name);
    const secondChanged = changedFiles.has(second.name);
    if (!firstChanged && !secondChanged) continue;
    // Present the PR-side copy first; when both files changed, keep jscpd's order.
    const [added, existing] = firstChanged ? [first, second] : [second, first];
    clones.push({ added, existing, kind: clone.kind ?? "exact", lines: clone.lines, tokens: clone.tokens });
  }
  return clones.sort((a, b) => b.tokens - a.tokens);
}

function location(side: CloneSide, context: CommentContext): string {
  const label = `${side.name}:${side.start}-${side.end}`;
  const url = `https://github.com/${context.repository}/blob/${context.headSha}/${side.name}#L${side.start}-L${side.end}`;
  return `[\`${label}\`](${url})`;
}

export function formatComment(clones: readonly NewClone[], context: CommentContext): string {
  if (clones.length === 0) {
    return [
      COMMENT_MARKER,
      "### Duplicate code (advisory)",
      "",
      `No new duplicated code as of ${context.headSha.slice(0, 7)}.`,
    ].join("\n");
  }

  const listed = clones.slice(0, MAX_LISTED_CLONES);
  const rows = listed.map(
    (clone) =>
      `| ${location(clone.added, context)} | ${location(clone.existing, context)} | ${clone.kind} | ${clone.lines} | ${clone.tokens} |`,
  );
  const omitted = clones.length - listed.length;

  return [
    COMMENT_MARKER,
    "### Duplicate code (advisory)",
    "",
    `This PR introduces ${clones.length === 1 ? "1 code block that repeats" : `${clones.length} code blocks that repeat`} existing code (jscpd, compared with the merge base). This check never fails the PR.`,
    "",
    "| New in this PR | Repeats | Kind | Lines | Tokens |",
    "| --- | --- | --- | ---: | ---: |",
    ...rows,
    ...(omitted > 0 ? ["", `${omitted} smaller match${omitted === 1 ? "" : "es"} not listed.`] : []),
    "",
    "**For reviewers and coding agents:** decide each entry individually.",
    "",
    "- **Reuse or extract** when both copies encode the same rule and should change together. Import the existing code if its module is the right owner; otherwise move it to the folder or package that owns the concept and update both callers.",
    "- **Keep the duplication** when the copies have different reasons to change, extraction would add a dependency across a package or application boundary, or the shared shape is coincidental. Say why in a reply so the decision is visible.",
    "",
    "Run `pnpm lint:duplicates:new` locally to reproduce against `origin/main`.",
  ].join("\n");
}

function main(argv: readonly string[]): void {
  const [reportPath, changedFilesPath, repository, headSha] = argv;
  if (!reportPath || !changedFilesPath || !repository || !headSha) {
    throw new Error("usage: report-new-clones.ts <jscpd-report.json> <changed-files.txt> <owner/repo> <head-sha>");
  }
  const report = JSON.parse(readFileSync(reportPath, "utf8")) as JscpdReport;
  const changedFiles = new Set(
    readFileSync(changedFilesPath, "utf8")
      .split(/\r?\n/)
      .map((line) => normalizePath(line.trim()))
      .filter(Boolean),
  );
  const clones = selectNewClones(report, changedFiles);
  process.stdout.write(`${formatComment(clones, { repository, headSha })}\n`);
  if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `new_clones=${clones.length}\n`);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  main(process.argv.slice(2));
}
