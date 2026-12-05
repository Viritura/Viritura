import assert from "node:assert/strict";
import test from "node:test";
import { COMMENT_MARKER, formatComment, selectNewClones, type JscpdReport } from "./report-new-clones.ts";

const context = { repository: "Viritura/Viritura", headSha: "0123456789abcdef" };
const ordinarySource = Array.from({ length: 100 }, (_, index) => `const value${index} = call${index}();`).join("\n");
const sourceReader =
  (sources: ReadonlyMap<string, string> = new Map()) =>
  (path: string): string =>
    sources.get(path) ?? ordinarySource;

function clone(first: string, second: string, tokens: number, isNew = true): JscpdReport["duplicates"][number] {
  return {
    format: "typescript",
    kind: "exact",
    lines: 10,
    tokens,
    isNew,
    firstFile: { name: first, start: 1, end: 10 },
    secondFile: { name: second, start: 20, end: 29 },
  };
}

test("reports only new clones touching changed files, PR side first, largest first", () => {
  const report: JscpdReport = {
    duplicates: [
      clone("packages/a/old.ts", "packages/b/old.ts", 500, false),
      clone("packages/a/existing.ts", "apps/editor/src/added.ts", 60),
      clone("packages/a/x.ts", "packages/a/y.ts", 900),
      clone(".\\apps\\editor\\src\\added.ts", "packages/c/other.ts", 120),
    ],
  };
  const clones = selectNewClones(report, new Set(["apps/editor/src/added.ts"]), sourceReader());

  assert.deepEqual(
    clones.map((c) => [c.added.name, c.existing.name, c.tokens]),
    [
      ["apps/editor/src/added.ts", "packages/c/other.ts", 120],
      ["apps/editor/src/added.ts", "packages/a/existing.ts", 60],
    ],
  );
});

test("formats a linked, capped advisory comment and a resolved state", () => {
  const many = Array.from({ length: 27 }, (_, i) => clone(`src/new${i}.ts`, "src/base.ts", 100 - i));
  const changed = new Set(many.map((c) => c.firstFile.name));
  const body = formatComment(selectNewClones({ duplicates: many }, changed, sourceReader()), context);

  assert.ok(body.startsWith(COMMENT_MARKER));
  assert.match(body, /introduces 27 code blocks/);
  assert.match(body, /If the copies differ,.*check which behavior is correct/);
  assert.match(
    body,
    /\[`src\/new0\.ts:1-10`\]\(https:\/\/github\.com\/Viritura\/Viritura\/blob\/0123456789abcdef\/src\/new0\.ts#L1-L10\)/,
  );
  assert.doesNotMatch(body, /src\/new26\.ts/);
  assert.match(body, /2 smaller matches not listed/);

  const resolved = formatComment([], context);
  assert.ok(resolved.startsWith(COMMENT_MARKER));
  assert.match(resolved, /No new duplicated code as of 0123456/);
});

test("filters import-only clones but keeps matches that include implementation code", () => {
  const imports = ["import type {", "  first,", "  second,", '} from "@viritura/core"'].join("\n");
  const rustImports = ["use crate::{", "    first,", "    second,", "};"].join("\n");
  const mixed = ["use crate::first;", "use crate::second;", "", "fn implementation() {}"].join("\n");
  const sources = new Map([
    ["src/ts-a.ts", imports],
    ["src/ts-b.ts", imports],
    ["src/rust-a.rs", rustImports],
    ["src/rust-b.rs", rustImports],
    ["src/mixed-a.rs", mixed],
    ["src/mixed-b.rs", mixed],
  ]);
  const report: JscpdReport = {
    duplicates: [
      {
        ...clone("src/ts-a.ts", "src/ts-b.ts", 80),
        firstFile: { name: "src/ts-a.ts", start: 1, end: 4 },
        secondFile: { name: "src/ts-b.ts", start: 1, end: 4 },
      },
      {
        ...clone("src/rust-a.rs", "src/rust-b.rs", 80),
        format: "rust",
        firstFile: { name: "src/rust-a.rs", start: 1, end: 4 },
        secondFile: { name: "src/rust-b.rs", start: 1, end: 4 },
      },
      {
        ...clone("src/mixed-a.rs", "src/mixed-b.rs", 80),
        format: "rust",
        firstFile: { name: "src/mixed-a.rs", start: 1, end: 4 },
        secondFile: { name: "src/mixed-b.rs", start: 1, end: 4 },
      },
    ],
  };

  const selected = selectNewClones(
    report,
    new Set(["src/ts-a.ts", "src/rust-a.rs", "src/mixed-a.rs"]),
    sourceReader(sources),
  );

  assert.deepEqual(
    selected.map((item) => item.added.name),
    ["src/mixed-a.rs"],
  );
});

test("filters partial Rust import directives without hiding implementation", () => {
  const source = [
    "use crate::{",
    "    first,",
    "};",
    "use crate::second;",
    "use crate::{",
    "    third,",
    "};",
    "fn implementation() {}",
  ].join("\n");
  const sources = new Map([
    ["src/a.rs", source],
    ["src/b.rs", source],
  ]);
  const report: JscpdReport = {
    duplicates: [
      {
        ...clone("src/a.rs", "src/b.rs", 80),
        format: "rust",
        firstFile: { name: "src/a.rs", start: 3, end: 5 },
        secondFile: { name: "src/b.rs", start: 3, end: 5 },
      },
      {
        ...clone("src/a.rs", "src/b.rs", 70),
        format: "rust",
        firstFile: { name: "src/a.rs", start: 3, end: 8 },
        secondFile: { name: "src/b.rs", start: 3, end: 8 },
      },
    ],
  };
  const selected = selectNewClones(report, new Set(["src/a.rs"]), sourceReader(sources));
  assert.equal(selected.length, 1);
  assert.equal(selected[0].tokens, 70);
});

test("keeps Rust clones with implementation on an inner attribute line", () => {
  const source = ["use crate::first;", "#![allow(dead_code)] fn work() {}"].join("\n");
  const sources = new Map([
    ["src/a.rs", source],
    ["src/b.rs", source],
  ]);
  const report: JscpdReport = {
    duplicates: [
      {
        ...clone("src/a.rs", "src/b.rs", 80),
        format: "rust",
        firstFile: { name: "src/a.rs", start: 1, end: 2 },
        secondFile: { name: "src/b.rs", start: 1, end: 2 },
      },
    ],
  };
  assert.equal(selectNewClones(report, new Set(["src/a.rs"]), sourceReader(sources)).length, 1);
});

test("filters clones inside inline Rust cfg(test) modules only", () => {
  const testModule = [
    "pub fn production() { do_work(); }",
    "",
    "#[cfg(test)]",
    "mod tests {",
    '    const BRACE: &str = "}";',
    '    const RAW_BRACE: &str = r###"} } {"###;',
    "    /* { ignored } */",
    "    fn repeated_setup() { make_fixture(); }",
    "}",
    "",
  ].join("\n");
  const sources = new Map([
    ["src/a.rs", testModule],
    ["src/b.rs", testModule],
    ["src/c.rs", testModule],
  ]);
  const report: JscpdReport = {
    duplicates: [
      {
        ...clone("src/a.rs", "src/b.rs", 80),
        format: "rust",
        firstFile: { name: "src/a.rs", start: 8, end: 8 },
        secondFile: { name: "src/b.rs", start: 8, end: 8 },
      },
      {
        ...clone("src/a.rs", "src/c.rs", 70),
        format: "rust",
        firstFile: { name: "src/a.rs", start: 1, end: 1 },
        secondFile: { name: "src/c.rs", start: 1, end: 1 },
      },
    ],
  };

  const selected = selectNewClones(report, new Set(["src/a.rs"]), sourceReader(sources));

  assert.deepEqual(
    selected.map((item) => item.added.name),
    ["src/a.rs"],
  );
  assert.equal(selected[0].added.start, 1);
});
