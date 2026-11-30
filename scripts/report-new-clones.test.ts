import assert from "node:assert/strict";
import test from "node:test";
import { COMMENT_MARKER, formatComment, selectNewClones, type JscpdReport } from "./report-new-clones.ts";

const context = { repository: "Viritura/Viritura", headSha: "0123456789abcdef" };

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
  const clones = selectNewClones(report, new Set(["apps/editor/src/added.ts"]));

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
  const body = formatComment(selectNewClones({ duplicates: many }, changed), context);

  assert.ok(body.startsWith(COMMENT_MARKER));
  assert.match(body, /introduces 27 code blocks/);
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
