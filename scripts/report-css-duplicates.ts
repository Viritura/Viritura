/**
 * Advisory report of CSS declaration blocks that a branch copies from existing
 * rules, based on Fallow's `css-duplicate-block` analysis.
 *
 * Fallow runs on two CSS-only exports: the merge base and the working tree.
 * Each reported rule is then read with PostCSS to recover its selector, at-rule
 * context, and declarations, because Fallow only reports a path and start line.
 * Groups are matched by declaration content and members by path, selector, and
 * context, so line shifts never make an existing duplicate look new.
 *
 * Usage:
 *   node scripts/report-css-duplicates.ts [--base <ref>] [--repository <owner/repo>] [--head-sha <sha>]
 */
import { execFileSync, spawnSync } from "node:child_process";
import { appendFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import postcss from "postcss";
import type { AtRule, Container, Declaration, Rule } from "postcss";

export const COMMENT_MARKER = "<!-- viritura:duplicate-css -->";
export const MIN_DECLARATIONS = 5;
const MAX_LISTED_GROUPS = 25;
const MAX_LISTED_MATCHES = 3;

export interface CssRuleRef {
  path: string;
  startLine: number;
  endLine: number;
  selector: string;
  /** Enclosing at-rules and parent rules, outermost first. */
  context: string[];
  /** Normalized `property: value` texts in source order. */
  declarations: string[];
}

export interface DuplicateGroup {
  members: CssRuleRef[];
}

export interface NewDuplicate {
  added: CssRuleRef[];
  existing: CssRuleRef[];
  declarations: number;
  notes: string[];
}

interface CommentContext {
  repository: string;
  headSha: string;
}

interface FallowOccurrence {
  path: string;
  line: number;
}

interface FallowReport {
  css_analytics?: { duplicate_declaration_blocks?: Array<{ occurrences: FallowOccurrence[] }> };
}

const normalizePath = (path: string): string => path.replace(/\\/g, "/").replace(/^\.\//, "");
const contextLabel = (rule: CssRuleRef): string => rule.context.join(" > ") || "top level";
const memberKey = (rule: CssRuleRef): string => `${rule.path}\0${rule.selector}\0${rule.context.join("\0")}`;
const groupKey = (group: DuplicateGroup): string => [...(group.members[0]?.declarations ?? [])].sort().join("\n");

function normalizeDeclaration(declaration: Declaration): string {
  const property = declaration.prop.startsWith("--") ? declaration.prop : declaration.prop.toLowerCase();
  const value = declaration.value
    .replace(/\s+/g, " ")
    .replace(/\s*,\s*/g, ", ")
    .trim();
  return `${property}: ${value}${declaration.important ? " !important" : ""}`;
}

/** Describes every rule in a stylesheet, keyed by the line its selector starts on. */
export function describeRules(path: string, css: string): Map<number, CssRuleRef> {
  const rules = new Map<number, CssRuleRef>();
  postcss.parse(css, { from: path }).walkRules((rule: Rule) => {
    const context: string[] = [];
    for (let parent: Container | undefined = rule.parent; parent && parent.type !== "root"; parent = parent.parent) {
      if (parent.type === "atrule") {
        const atRule = parent as AtRule;
        context.unshift(`@${atRule.name} ${atRule.params}`.trim());
      } else if (parent.type === "rule") {
        context.unshift((parent as Rule).selector.replace(/\s+/g, " ").trim());
      }
    }
    const startLine = rule.source?.start?.line;
    if (startLine === undefined) return;
    rules.set(startLine, {
      path,
      startLine,
      endLine: rule.source?.end?.line ?? startLine,
      selector: rule.selector.replace(/\s+/g, " ").trim(),
      context,
      declarations: (rule.nodes ?? [])
        .filter((node): node is Declaration => node.type === "decl")
        .map(normalizeDeclaration),
    });
  });
  return rules;
}

function repeatedPropertyOrder(rule: CssRuleRef): string {
  const byProperty = new Map<string, string[]>();
  for (const declaration of rule.declarations) {
    const property = declaration.slice(0, declaration.indexOf(":"));
    byProperty.set(property, [...(byProperty.get(property) ?? []), declaration]);
  }
  return [...byProperty.entries()]
    .filter(([, values]) => values.length > 1)
    .map(([, values]) => values.join(" ; "))
    .sort()
    .join("\n");
}

function notesFor(members: readonly CssRuleRef[]): string[] {
  const notes: string[] = [];
  const contexts = [...new Set(members.map(contextLabel))];
  if (contexts.length > 1) notes.push(`different contexts: ${contexts.map((context) => `\`${context}\``).join(", ")}`);
  if (new Set(members.map(repeatedPropertyOrder)).size > 1) {
    notes.push("repeated properties appear in a different order, so the copies may not render the same");
  }
  return notes;
}

export function selectNewDuplicates(
  base: readonly DuplicateGroup[],
  head: readonly DuplicateGroup[],
  changedFiles: ReadonlySet<string>,
  minDeclarations = MIN_DECLARATIONS,
): NewDuplicate[] {
  const baseMembers = new Map<string, Set<string>>();
  for (const group of base) {
    const members = baseMembers.get(groupKey(group)) ?? new Set<string>();
    for (const member of group.members) members.add(memberKey(member));
    baseMembers.set(groupKey(group), members);
  }

  const duplicates: NewDuplicate[] = [];
  for (const group of head) {
    const declarations = group.members[0]?.declarations.length ?? 0;
    if (declarations < minDeclarations) continue;
    const known = baseMembers.get(groupKey(group)) ?? new Set<string>();
    const added = group.members.filter((member) => !known.has(memberKey(member)) && changedFiles.has(member.path));
    if (added.length === 0) continue;
    const existing = group.members.filter((member) => !added.includes(member));
    duplicates.push({ added, existing, declarations, notes: notesFor(group.members) });
  }
  return duplicates.sort(
    (a, b) => b.declarations - a.declarations || (a.added[0]?.path ?? "").localeCompare(b.added[0]?.path ?? ""),
  );
}

function location(rule: CssRuleRef, context: CommentContext): string {
  const url = `https://github.com/${context.repository}/blob/${context.headSha}/${rule.path}#L${rule.startLine}-L${rule.endLine}`;
  const inContext = rule.context.length > 0 ? ` in \`${rule.context.join(" > ")}\`` : "";
  return `[\`${rule.path}:${rule.startLine}\`](${url}) \`${rule.selector.replace(/\|/g, "\\|")}\`${inContext.replace(/\|/g, "\\|")}`;
}

function locations(rules: readonly CssRuleRef[], context: CommentContext): string {
  const listed = rules.slice(0, MAX_LISTED_MATCHES).map((rule) => location(rule, context));
  const omitted = rules.length - listed.length;
  return [...listed, ...(omitted > 0 ? [`and ${omitted} more`] : [])].join("<br>");
}

export function formatComment(duplicates: readonly NewDuplicate[], context: CommentContext): string {
  const heading = [COMMENT_MARKER, "### Duplicate CSS (advisory)", ""];
  if (duplicates.length === 0) {
    return [...heading, `No new duplicated CSS declaration blocks as of ${context.headSha.slice(0, 7)}.`].join("\n");
  }

  const listed = duplicates.slice(0, MAX_LISTED_GROUPS);
  const omitted = duplicates.length - listed.length;
  const rows = listed.map((duplicate) => {
    const matches =
      duplicate.existing.length > 0 ? locations(duplicate.existing, context) : "other new rules in this PR";
    return `| ${locations(duplicate.added, context)} | ${matches} | ${duplicate.declarations} | ${duplicate.notes.join("; ")} |`;
  });
  const count = duplicates.length === 1 ? "1 group of CSS rules" : `${duplicates.length} groups of CSS rules`;

  return [
    ...heading,
    `This PR adds rules whose declarations repeat other rules: ${count} with ${MIN_DECLARATIONS}+ identical declarations in any order (Fallow \`css-duplicate-block\`, compared with the merge base). This check never fails the PR.`,
    "",
    "| New in this PR | Same declarations as | Declarations | Notes |",
    "| --- | --- | ---: | --- |",
    ...rows,
    ...(omitted > 0 ? ["", `${omitted} more group${omitted === 1 ? "" : "s"} not listed.`] : []),
    "",
    "**For reviewers and coding agents:** identical declarations are a candidate for sharing, not proof that sharing is safe. Decide each entry individually.",
    "",
    "- **Reuse** when both rules style the same concept: use the existing `@viritura/ui` component, `composes` the existing class, or move the block to the package that owns it.",
    "- **Keep the copy** when the rules have different reasons to change, live in separately deployed apps, or apply under a different `@media`/`@container` context, where `composes` cannot reach. Reply with the reason.",
    "- **Check the cascade** before extracting: selector specificity, source order, and repeated fallback properties decide which value wins.",
    "",
    "Run `pnpm lint:duplicates:css` locally to reproduce against `origin/main`.",
  ].join("\n");
}

function git(args: readonly string[]): string {
  return execFileSync("git", args, { encoding: "utf8", maxBuffer: 1 << 28 });
}

function readBlobs(ref: string, paths: readonly string[]): Map<string, string> {
  const blobs = new Map<string, string>();
  if (paths.length === 0) return blobs;
  const output = spawnSync("git", ["cat-file", "--batch"], {
    input: paths.map((path) => `${ref}:${path}`).join("\n") + "\n",
    maxBuffer: 1 << 28,
  });
  if (output.status !== 0) throw new Error(`git cat-file failed: ${output.stderr.toString()}`);
  const buffer = output.stdout;
  let offset = 0;
  for (const path of paths) {
    const headerEnd = buffer.indexOf(10, offset);
    const [, type, size] = buffer.subarray(offset, headerEnd).toString("utf8").split(" ");
    if (type !== "blob") throw new Error(`could not read ${ref}:${path}`);
    const start = headerEnd + 1;
    blobs.set(path, buffer.subarray(start, start + Number(size)).toString("utf8"));
    offset = start + Number(size) + 1;
  }
  return blobs;
}

function runFallow(root: string): FallowOccurrence[][] {
  const launcher = fileURLToPath(import.meta.resolve("fallow/bin/fallow"));
  const result = spawnSync(
    process.execPath,
    [launcher, "health", "--css", "--format", "json", "--quiet", "--no-cache", "--root", root],
    { encoding: "utf8", maxBuffer: 1 << 28 },
  );
  let report: FallowReport;
  try {
    report = JSON.parse(result.stdout) as FallowReport;
  } catch {
    throw new Error(`fallow did not produce JSON (exit ${result.status}): ${result.stderr}`);
  }
  return (report.css_analytics?.duplicate_declaration_blocks ?? []).map((group) =>
    group.occurrences.map((occurrence) => ({ path: normalizePath(occurrence.path), line: occurrence.line })),
  );
}

interface Snapshot {
  groups: DuplicateGroup[];
  unparsed: string[];
}

function analyze(files: ReadonlyMap<string, string>): Snapshot {
  const root = mkdtempSync(join(tmpdir(), "viritura-css-"));
  try {
    for (const [path, css] of files) {
      const target = join(root, path);
      mkdirSync(dirname(target), { recursive: true });
      writeFileSync(target, css);
    }
    const rulesByFile = new Map<string, Map<number, CssRuleRef>>();
    const unparsed: string[] = [];
    for (const [path, css] of files) {
      try {
        rulesByFile.set(path, describeRules(path, css));
      } catch {
        unparsed.push(path);
      }
    }
    const groups = runFallow(root).map((occurrences) => ({
      members: occurrences.flatMap((occurrence) => {
        const rule = rulesByFile.get(occurrence.path)?.get(occurrence.line);
        return rule ? [rule] : [];
      }),
    }));
    return { groups: groups.filter((group) => group.members.length > 1), unparsed };
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

function option(argv: readonly string[], name: string): string | undefined {
  const index = argv.indexOf(name);
  return index >= 0 ? argv[index + 1] : undefined;
}

function main(argv: readonly string[]): void {
  const baseRef = option(argv, "--base") ?? "origin/main";
  const repository = option(argv, "--repository") ?? process.env.GITHUB_REPOSITORY ?? "Viritura/Viritura";
  const headSha = option(argv, "--head-sha") ?? git(["rev-parse", "HEAD"]).trim();
  const mergeBase = git(["merge-base", baseRef, "HEAD"]).trim();

  const lines = (text: string): string[] => text.split(/\r?\n/).map(normalizePath).filter(Boolean);
  const isCss = (path: string): boolean => path.endsWith(".css");
  const changedFiles = new Set([
    ...lines(git(["diff", "--name-only", "--diff-filter=AMR", mergeBase])),
    ...lines(git(["ls-files", "--others", "--exclude-standard"])),
  ]);
  const basePaths = lines(git(["ls-tree", "-r", "--name-only", mergeBase])).filter(isCss);
  const headPaths = lines(git(["ls-files", "--cached", "--others", "--exclude-standard"]))
    .filter(isCss)
    .filter((path) => existsSync(path));

  const base = analyze(readBlobs(mergeBase, basePaths));
  const head = analyze(new Map(headPaths.map((path) => [path, readFileSync(path, "utf8")])));
  const duplicates = selectNewDuplicates(base.groups, head.groups, changedFiles);

  const unparsed = head.unparsed.filter((path) => changedFiles.has(path));
  const parseNote =
    unparsed.length > 0
      ? ["", `Could not parse ${unparsed.map((path) => `\`${path}\``).join(", ")}; run \`pnpm lint:css\`.`]
      : [];
  process.stdout.write(`${[formatComment(duplicates, { repository, headSha }), ...parseNote].join("\n")}\n`);
  if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `new_duplicates=${duplicates.length}\n`);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  main(process.argv.slice(2));
}
