import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";

test(
  "WASM cache tracks glyph data and optimizer versions and rejects a failed version probe",
  { skip: process.platform === "win32" },
  (t) => {
    const root = mkdtempSync(join(tmpdir(), "viritura-wasm-cache-"));
    t.after(() => rmSync(root, { recursive: true, force: true }));
    const scripts = join(root, "scripts");
    const bin = join(root, "bin");
    const output = join(root, "engine/viritura-wasm/pkg-browser");
    mkdirSync(scripts, { recursive: true });
    mkdirSync(bin);
    mkdirSync(output, { recursive: true });
    writeFileSync(join(root, "package.json"), '{"type":"module"}');
    copyFileSync(resolve(dirname(fileURLToPath(import.meta.url)), "build-wasm.ts"), join(scripts, "build-wasm.ts"));
    for (const name of [
      "package.json",
      "viritura_wasm.js",
      "viritura_wasm.d.ts",
      "viritura_wasm_bg.wasm",
      "viritura_wasm_bg.wasm.d.ts",
    ]) {
      writeFileSync(join(output, name), "fixture");
    }
    const tool = (name: string, body: string) => {
      const path = join(bin, name);
      writeFileSync(path, `#!/bin/sh\n${body}\n`);
      chmodSync(path, 0o755);
    };
    tool("rustc", 'echo "rustc fixture"');
    tool("wasm-pack", 'if [ "$1" = "--version" ]; then echo "wasm-pack fixture"; fi');
    const build = (path = bin, ...args: string[]) =>
      spawnSync(process.execPath, ["--experimental-strip-types", join(scripts, "build-wasm.ts"), ...args], {
        cwd: root,
        env: { ...process.env, PATH: path },
        encoding: "utf8",
      });

    const key = build(bin, "--cache-key");
    assert.equal(key.status, 0, key.stderr);
    assert.match(key.stdout, /^[a-f0-9]{64}\n$/);
    assert.match(build().stdout, /WASM cache miss/);
    assert.match(build().stdout, /WASM cache hit/);
    const managedHash = readFileSync(join(output, ".build-cache.json"), "utf8");
    assert.equal(JSON.parse(managedHash).inputHash, key.stdout.trim());

    tool("wasm-opt", 'echo "optimizer broken" >&2; exit 1');
    const failed = build();
    assert.notEqual(failed.status, 0);
    assert.match(failed.stderr, /wasm-opt --version failed: optimizer broken/);
    assert.equal(readFileSync(join(output, ".build-cache.json"), "utf8"), managedHash);

    writeFileSync(join(bin, "wasm-opt"), "#!/missing-interpreter\n");
    chmodSync(join(bin, "wasm-opt"), 0o755);
    const missingInterpreter = build();
    assert.notEqual(missingInterpreter.status, 0);
    assert.match(missingInterpreter.stderr, /wasm-opt --version failed:.*ENOENT/);
    assert.equal(readFileSync(join(output, ".build-cache.json"), "utf8"), managedHash);

    tool("wasm-opt", "exit 0");
    const empty = build();
    assert.notEqual(empty.status, 0);
    assert.match(empty.stderr, /wasm-opt --version returned an empty version/);

    tool("wasm-opt", 'echo "wasm-opt version 108"');
    assert.match(build().stdout, /WASM cache miss/);
    assert.match(build().stdout, /WASM cache hit/);
    tool("wasm-opt", 'echo "wasm-opt version 117"');
    assert.match(build().stdout, /WASM cache miss/);
    assert.match(build().stdout, /WASM cache hit/);

    rmSync(join(bin, "wasm-opt"));
    const relativeBin = join(root, "engine/viritura-wasm/optimizer");
    mkdirSync(relativeBin);
    writeFileSync(join(relativeBin, "wasm-opt"), '#!/bin/sh\necho "wasm-opt version 120"\n');
    chmodSync(join(relativeBin, "wasm-opt"), 0o755);
    assert.match(build(`${bin}${delimiter}optimizer`).stdout, /WASM cache miss/);
    assert.notEqual(readFileSync(join(output, ".build-cache.json"), "utf8"), managedHash);
    assert.match(build(`${bin}${delimiter}optimizer`).stdout, /WASM cache hit/);

    tool("wasm-opt", 'echo "optimizer broken" >&2; exit 1');
    assert.match(build(bin, "--dev").stdout, /WASM cache miss/);
    assert.match(build(bin, "--dev").stdout, /WASM cache hit/);

    mkdirSync(join(root, "assets/fonts"), { recursive: true });
    mkdirSync(join(root, "engine/viritura-engine"), { recursive: true });
    for (const input of [
      "assets/fonts/glyphnames.json",
      "assets/fonts/bravura_metadata.json",
      "engine/viritura-engine/build.rs",
    ]) {
      writeFileSync(join(root, input), "initial");
      assert.match(build(bin, "--dev").stdout, /WASM cache miss/, `added ${input}`);
      assert.match(build(bin, "--dev").stdout, /WASM cache hit/);
      writeFileSync(join(root, input), "changed");
      assert.match(build(bin, "--dev").stdout, /WASM cache miss/, `changed ${input}`);
      assert.match(build(bin, "--dev").stdout, /WASM cache hit/);
    }
  },
);
