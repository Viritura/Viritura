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

type SourceReader = (path: string) => string;
type RustTestRange = readonly [number, number];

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

function countNewlines(source: string, start: number, end: number): number {
  let count = 0;
  for (let index = start; index < end; index++) {
    if (source[index] === "\n") count++;
  }
  return count;
}

function skipBlockComment(source: string, start: number): number {
  let depth = 1;
  let index = start + 2;
  while (index < source.length && depth > 0) {
    if (source.startsWith("/*", index)) {
      depth++;
      index += 2;
    } else if (source.startsWith("*/", index)) {
      depth--;
      index += 2;
    } else {
      index++;
    }
  }
  return index;
}

function rawStringEnd(source: string, start: number): number | undefined {
  const prefixLength = source.startsWith("br", start) ? 2 : source[start] === "r" ? 1 : 0;
  const previous = source[start - 1];
  if (prefixLength === 0 || (previous !== undefined && /[A-Za-z0-9_]/.test(previous))) return undefined;

  let quote = start + prefixLength;
  while (source[quote] === "#") quote++;
  if (source[quote] !== '"') return undefined;
  const closing = `"${"#".repeat(quote - start - prefixLength)}`;
  const end = source.indexOf(closing, quote + 1);
  return end < 0 ? source.length : end + closing.length;
}

function quotedStringEnd(source: string, start: number): number {
  let index = start + 1;
  while (index < source.length) {
    if (source[index] === "\\") {
      index += 2;
    } else if (source[index] === '"') {
      return index + 1;
    } else {
      index++;
    }
  }
  return index;
}

function charLiteralLength(source: string, start: number): number {
  const charLiteral = /^'(?:\\(?:[nrt0\\'"]|x[\da-fA-F]{2}|u\{[\da-fA-F_]+\}|.)|[^'\\\r\n])'/.exec(
    source.slice(start, start + 32),
  );
  return charLiteral?.[0].length ?? 0;
}

function bracePairs(source: string): Map<number, RustTestRange> {
  const pairs = new Map<number, RustTestRange>();
  const stack: Array<{ index: number; line: number }> = [];
  let line = 1;
  let index = 0;
  while (index < source.length) {
    const character = source[index];
    if (character === "\n") {
      line++;
      index++;
      continue;
    }
    if (source.startsWith("//", index)) {
      const newline = source.indexOf("\n", index + 2);
      index = newline < 0 ? source.length : newline;
      continue;
    }
    if (source.startsWith("/*", index)) {
      const end = skipBlockComment(source, index);
      line += countNewlines(source, index, end);
      index = end;
      continue;
    }

    const rawEnd = rawStringEnd(source, index);
    if (rawEnd !== undefined) {
      line += countNewlines(source, index, rawEnd);
      index = rawEnd;
      continue;
    }
    if (character === '"') {
      const end = quotedStringEnd(source, index);
      line += countNewlines(source, index, end);
      index = end;
      continue;
    }
    if (character === "'") {
      const length = charLiteralLength(source, index);
      if (length > 0) {
        index += length;
        continue;
      }
    }
    if (character === "{") {
      stack.push({ index, line });
    } else if (character === "}") {
      const opening = stack.pop();
      if (opening !== undefined) pairs.set(opening.index, [opening.line, line]);
    }
    index++;
  }
  return pairs;
}

function rustTestModuleRanges(source: string): Array<[number, number]> {
  const lines = source.split(/\r?\n/);
  const pairs = bracePairs(source);
  const ranges: Array<[number, number]> = [];
  const lineOffsets: number[] = [];
  lineOffsets.push(0);
  for (const match of source.matchAll(/\r?\n/g)) {
    lineOffsets.push((match.index ?? 0) + match[0].length);
  }
  const openings = [...pairs.entries()].sort(([first], [second]) => first - second);

  for (let index = 0; index < lines.length; index++) {
    const line = lines[index];
    if (!/^\s*#\[\s*cfg\s*\(\s*test\s*\)\s*\]\s*$/.test(line)) {
      continue;
    }

    let moduleLine = index + 1;
    for (; moduleLine < Math.min(lines.length, index + 12); moduleLine++) {
      const trimmed = lines[moduleLine].trim();
      if (!trimmed || trimmed.startsWith("//") || trimmed.startsWith("#[")) continue;
      const declaration = /^(?:\s*)(?:pub(?:\([^)]*\))?\s+)?mod\s+[A-Za-z_]\w*\b/.exec(lines[moduleLine]);
      if (!declaration) break;

      const headerEnd = lineOffsets[moduleLine] + declaration[0].length;
      if (/^\s*;/.test(lines[moduleLine].slice(declaration[0].length))) break;
      const opening = openings.find(
        ([braceIndex, [openingLine]]) => braceIndex >= headerEnd && openingLine <= moduleLine + 8,
      )?.[1];
      if (opening) ranges.push([index + 1, opening[1]]);
      break;
    }
  }
  return ranges;
}

function isWithinRange(side: CloneSide, ranges: readonly RustTestRange[]): boolean {
  return ranges.some(([start, end]) => side.start >= start && side.end <= end);
}

function isImportOnlyClone(format: string, lines: readonly string[]): boolean {
  const directives = lines.map((line) => line.trim()).filter(Boolean);
  if (directives.length === 0) return false;

  let inDirective = false;
  let foundDirective = false;
  for (const line of directives) {
    if (line.startsWith("//") || line.startsWith("/*")) continue;
    if (format === "rust" && /^#!\[[^\]]*\]\s*$/.test(line)) continue;

    const startsDirective =
      /^import\b/.test(line) ||
      (format === "rust" && /^use\b/.test(line)) ||
      (format === "csharp" && /^using\b(?!\s*\()/.test(line));
    if (!inDirective) {
      if (!startsDirective) return false;
      inDirective = true;
      foundDirective = true;
    } else if (startsDirective) {
      return false;
    }

    if (!/^[\sA-Za-z0-9_$@./:*{},;'"<>#-]+$/.test(line)) return false;
    if (
      /\b(?:return|const|let|var|function|async|await|fn|pub|struct|enum|impl|class|interface|if|else|for|while|match)\b/.test(
        line,
      )
    ) {
      return false;
    }

    const withoutLineComment = line.replace(/\s+\/\/.*$/, "");
    if (
      /;\s*$/.test(withoutLineComment) ||
      ((format === "typescript" || format === "javascript" || format === "jsx") &&
        /(?:\bfrom\s*)?["'][^"']+["']\s*$/.test(withoutLineComment))
    ) {
      inDirective = false;
    }
  }
  return foundDirective && !inDirective;
}

export function selectNewClones(
  report: JscpdReport,
  changedFiles: ReadonlySet<string>,
  readSource: SourceReader,
): NewClone[] {
  const clones: NewClone[] = [];
  const sourceCache = new Map<string, string[]>();
  const rustTestRangeCache = new Map<string, Array<[number, number]>>();
  const linesFor = (path: string): string[] => {
    const normalized = normalizePath(path);
    let lines = sourceCache.get(normalized);
    if (!lines) {
      lines = readSource(normalized).split(/\r?\n/);
      sourceCache.set(normalized, lines);
    }
    return lines;
  };
  const rustRangesFor = (path: string): Array<[number, number]> => {
    let ranges = rustTestRangeCache.get(path);
    if (!ranges) {
      ranges = rustTestModuleRanges(linesFor(path).join("\n"));
      rustTestRangeCache.set(path, ranges);
    }
    return ranges;
  };
  const snippetFor = (side: CloneSide, format: string): string[] => {
    const lines = linesFor(side.name);
    let start = side.start - 1;
    let end = side.end;
    if (format === "rust") {
      while (start > 0 && !/^\s*(?:use\b|#!\[)/.test(lines[start]) && !/;\s*$/.test(lines[start - 1])) {
        start--;
      }
      while (end < lines.length && !/;\s*$/.test(lines[end - 1]) && !/^\s*#!\[/.test(lines[end - 1])) {
        end++;
      }
    }
    return lines.slice(start, end);
  };

  for (const clone of report.duplicates) {
    if (!clone.isNew) continue;
    const first = { ...clone.firstFile, name: normalizePath(clone.firstFile.name) };
    const second = { ...clone.secondFile, name: normalizePath(clone.secondFile.name) };
    const firstChanged = changedFiles.has(first.name);
    const secondChanged = changedFiles.has(second.name);
    if (!firstChanged && !secondChanged) continue;
    // Present the PR-side copy first; when both files changed, keep jscpd's order.
    const [added, existing] = firstChanged ? [first, second] : [second, first];
    if (clone.format === "rust" && [first, second].some((side) => isWithinRange(side, rustRangesFor(side.name)))) {
      continue;
    }
    if (
      isImportOnlyClone(clone.format, snippetFor(first, clone.format)) &&
      isImportOnlyClone(clone.format, snippetFor(second, clone.format))
    ) {
      continue;
    }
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
    "- **If the copies differ,** check which behavior is correct before extracting; the divergence may be a bug worth fixing in both places.",
    "",
    "Run `pnpm lint:duplicates:new` locally to reproduce against the merge base with `origin/main`.",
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
  const clones = selectNewClones(report, changedFiles, (path) => readFileSync(path, "utf8"));
  process.stdout.write(`${formatComment(clones, { repository, headSha })}\n`);
  if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `new_clones=${clones.length}\n`);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  main(process.argv.slice(2));
}
