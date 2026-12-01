import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import test from "node:test";
import { engineInputsChanged } from "./engineInputs.ts";

test("deploy releases compare engine inputs with the latest stable release", (t) => {
  const root = mkdtempSync(join(tmpdir(), "viritura-engine-release-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const env = Object.fromEntries(Object.entries(process.env).filter(([name]) => !name.startsWith("GIT_")));
  const inheritedGitDir = process.env.GIT_DIR;
  process.env.GIT_DIR = join(root, "not-the-repository");
  t.after(() => {
    if (inheritedGitDir === undefined) delete process.env.GIT_DIR;
    else process.env.GIT_DIR = inheritedGitDir;
  });
  const git = (...args: string[]): void => {
    execFileSync("git", args, { cwd: root, stdio: "pipe", env });
  };
  const commit = (path: string, text: string): void => {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), text);
    git("add", ".");
    git(
      "-c",
      "user.name=Release Test",
      "-c",
      "user.email=release@example.invalid",
      "-c",
      "commit.gpgsign=false",
      "commit",
      "-m",
      "fixture",
    );
  };
  git("init");
  commit("packages/score-engine/src/index.ts", "initial");
  assert.equal(engineInputsChanged(root), true);
  git("tag", "score-engine-v0.2.9");
  assert.equal(engineInputsChanged(root), false);

  commit("apps/editor/src/index.ts", "editor-only");
  assert.equal(engineInputsChanged(root), false);
  commit("packages/renderer/src/index.ts", "renderer change");
  assert.equal(engineInputsChanged(root), true);
  git("tag", "score-engine-v0.2.10");
  assert.equal(engineInputsChanged(root), false);

  commit("scripts/build-score-engine-dist.ts", "archive change");
  assert.equal(engineInputsChanged(root), true);
  git("tag", "score-engine-v0.2.11");

  commit("pnpm-lock.yaml", "dependency change");
  assert.equal(engineInputsChanged(root), true);
  git("tag", "score-engine-v0.2.12");
  commit("engine/viritura-engine/src/lib.rs", "engraving change");
  assert.equal(engineInputsChanged(root), true);

  git("checkout", "score-engine-v0.2.10");
  assert.throws(() => engineInputsChanged(root), /older or divergent deploy/);
});

test("invalid repository state fails explicitly instead of treating it as unchanged", (t) => {
  const root = mkdtempSync(join(tmpdir(), "viritura-engine-release-invalid-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  assert.throws(() => engineInputsChanged(root), /git tag .* failed/);
});
