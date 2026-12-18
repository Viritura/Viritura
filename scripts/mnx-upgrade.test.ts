import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmdirSync, unlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { compactScoreReplacement, isCorpusPath } from "./mnx-upgrade/corpus";
import { extensionRows, extensionUsage } from "./mnx-upgrade/extensions";
import { diffSchemas } from "./mnx-upgrade/schema";
import { gitBlob, parseCatalog, repoRoot } from "./mnx-upgrade/upstream";

test("keeps a compact corpus score compact and preserves its trailing newline", () => {
  assert.equal(compactScoreReplacement('{"mnx":{}}', '{"mnx":{"version":1}}'), '{"mnx":{"version":1}}');
  assert.equal(compactScoreReplacement('{"mnx":{}}\n', '{"mnx":{"version":1}}'), '{"mnx":{"version":1}}\n');
  assert.equal(compactScoreReplacement('{\n  "mnx": {}\n}\n', '{"mnx":{"version":1}}'), undefined);
});

test("reports schema changes with nested pointers and suggests structurally similar definitions", () => {
  const shape = { properties: { notes: { type: "array" }, staff: { type: "integer" } } };
  const before = {
    $defs: { old: shape, unrelated: { properties: { position: { type: "number" } } } },
    properties: {
      "a/b": { type: "array", items: { $ref: "#/$defs/old" } },
      gone: true,
      nested: { properties: { kind: { enum: ["a", "b"] } }, required: ["kind"] },
    },
  };
  const after = {
    $defs: { new: { ...shape, description: "New name" } },
    properties: {
      "a/b": { type: "array", items: { $ref: "#/$defs/new" } },
      added: true,
      nested: { properties: { kind: { enum: ["c", "b"] } } },
    },
  };
  const result = diffSchemas(before, after);
  assert.deepEqual(result.definitions, [
    { path: "#", added: ["new"], removed: ["old", "unrelated"], renameCandidates: [{ from: "old", to: "new" }] },
  ]);
  assert.deepEqual(result.properties, [{ path: "#", added: ["added"], removed: ["gone"] }]);
  assert.equal(result.retyped[0]?.path, "#/properties/a~1b");
  assert.deepEqual(result.enums, [{ path: "#/properties/nested/properties/kind", added: ["c"], removed: ["a"] }]);
  assert.deepEqual(result.required, [{ path: "#/properties/nested", added: [], removed: ["kind"] }]);
});

test("rejects ambiguous catalog ids and paths and computes a Git-compatible blob id", () => {
  const entry = { slug: "hello-world", documentPath: "examples/json/hello-world.json" };
  const catalog = (...examples: (typeof entry)[]) => Buffer.from(JSON.stringify({ examples }));
  assert.equal(parseCatalog(catalog(entry))[0]?.filename, "hello-world.mnx");
  assert.throws(() => parseCatalog(catalog(entry, entry)), /duplicate/);
  assert.throws(() => parseCatalog(catalog({ ...entry, documentPath: "../schema.json" })), /path/);
  assert.equal(gitBlob(Buffer.from("hello\n")), "ce013625030ba8dba906f756967f9e9ca394464a");
});

test("only omits intentional invalid fixtures from the corpus", () => {
  assert.equal(isCorpusPath("mnx/fixtures/invalid/recovery/a.mnx"), false);
  assert.equal(isCorpusPath("mnx/fixtures/part/invalid/a.mnx"), false);
  assert.equal(isCorpusPath("mnx/fixtures/invalid-notes/a.mnx"), true);
  assert.equal(isCorpusPath("examples/invalid/a.mnx"), true);
  assert.equal(isCorpusPath("score.mnx.json"), false);
});

test("counts immediate vendor keys and keeps both zero-use declarations and undeclared occurrences", () => {
  const counts = new Map<string, number>();
  extensionUsage(
    {
      _x: { viritura: { staffMeters: { _x: { viritura: { nested: true } } } }, other: { ignored: true } },
      parts: [{ _x: { viritura: { staffMeters: [], custom: 1 } } }],
    },
    counts,
  );
  assert.deepEqual(
    extensionRows(
      { $defs: { "staff-meter": true }, properties: { meter: true } },
      { $defs: { "part-extensions": { properties: { staffMeters: true, unused: true } } } },
      counts,
    ),
    [
      { name: "custom", count: 1, slots: [], candidates: [] },
      { name: "nested", count: 1, slots: [], candidates: [] },
      {
        name: "staffMeters",
        count: 2,
        slots: ["part-extensions"],
        candidates: ["#/$defs/staff-meter", "#/properties/meter"],
      },
      { name: "unused", count: 0, slots: ["part-extensions"], candidates: [] },
    ],
  );
});

test("dry-run reports valid changes and schema failures without writing", () => {
  const directory = mkdtempSync(join(tmpdir(), "viritura-mnx-migrate-"));
  const modulePath = join(directory, "transform.mjs");
  const scorePath = "examples/score-viewer-react-minimal/public/sample.mnx";
  const scoreFile = join(repoRoot, scorePath);
  const before = readFileSync(scoreFile);
  const run = (...args: string[]) =>
    spawnSync(process.execPath, ["--import", "tsx", "scripts/migrate-mnx-corpus.ts", modulePath, ...args], {
      cwd: repoRoot,
      encoding: "utf8",
    });
  try {
    writeFileSync(
      modulePath,
      `export function transform(score, path) {
         if (path === "examples/score-viewer-react-minimal/public/sample.mnx") {
           return { ...score, _x: { test: { migrated: true } } };
         }
         return score;
       }`,
    );
    const dryRun = run("--dry-run");
    assert.equal(dryRun.status, 0, dryRun.stderr);
    assert.ok(dryRun.stdout.includes(`Would change: ${scorePath}`));
    assert.deepEqual(readFileSync(scoreFile), before);

    writeFileSync(
      modulePath,
      `export function transform(score, path) {
         if (path === "examples/score-viewer-react-minimal/public/sample.mnx") {
           return { ...score, _x: { test: { migrated: true } } };
         }
         return path === "mnx/upstream/examples/hello-world.mnx" ? {} : score;
       }`,
    );
    const failure = run("--dry-run");
    assert.equal(failure.status, 1);
    assert.match(failure.stderr, /hello-world\.mnx[\s\S]*must have required property/);
    assert.deepEqual(readFileSync(scoreFile), before);
  } finally {
    unlinkSync(modulePath);
    rmdirSync(directory);
  }
});
