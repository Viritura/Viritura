import assert from "node:assert/strict";
import test from "node:test";
import {
  deriveSlug,
  getCoordinationRoot,
  getHostUserEnvironment,
  getProfiles,
  getStateRoot,
  needsWasm,
  useWslNativeWatch,
} from "./config.ts";
import { runStackCommand } from "./stack.ts";

test("uses native per-user state directories", () => {
  assert.equal(
    getStateRoot("win32", { LOCALAPPDATA: "C:\\Users\\dev\\AppData\\Local" }, "C:\\Users\\dev"),
    "C:\\Users\\dev\\AppData\\Local\\Viritura\\dev",
  );
  assert.equal(getStateRoot("darwin", {}, "/Users/dev"), "/Users/dev/Library/Application Support/Viritura/dev");
  assert.equal(getStateRoot("linux", { XDG_STATE_HOME: "/var/state/dev" }, "/home/dev"), "/var/state/dev/viritura/dev");
  assert.equal(getStateRoot("linux", {}, "/home/dev"), "/home/dev/.local/state/viritura/dev");
});

test("uses an explicitly shared coordination directory without changing the API state directory", () => {
  const stateRoot = "/home/dev/.local/state/viritura/dev";
  assert.equal(getCoordinationRoot("linux", {}, stateRoot), stateRoot);
  assert.equal(
    getCoordinationRoot("linux", { VIRITURA_DEV_COORDINATION_ROOT: "/mnt/c/Users/dev/state/" }, stateRoot),
    "/mnt/c/Users/dev/state/",
  );
  assert.equal(
    getCoordinationRoot("win32", { VIRITURA_DEV_COORDINATION_ROOT: "C:\\state\\" }, "C:\\local"),
    "C:\\state\\",
  );
  assert.throws(() => getCoordinationRoot("linux", { VIRITURA_DEV_COORDINATION_ROOT: "" }, stateRoot), /absolute path/);
  assert.throws(
    () => getCoordinationRoot("linux", { VIRITURA_DEV_COORDINATION_ROOT: "relative/path" }, stateRoot),
    /absolute path/,
  );
});

test("native container watching is enabled only for WSL Linux filesystems", () => {
  assert.equal(useWslNativeWatch("linux", { WSL_DISTRO_NAME: "Ubuntu" }, 0xef53), true);
  assert.equal(useWslNativeWatch("linux", { WSL_DISTRO_NAME: "Ubuntu" }, 0x01021997), false);
  assert.equal(useWslNativeWatch("linux", {}, 0xef53), false);
  assert.equal(useWslNativeWatch("win32", {}, 0xef53), false);
});

test("containers run as the host user only on Linux hosts", () => {
  assert.deepEqual(getHostUserEnvironment("linux", 1000, 1001), {
    VIRITURA_HOST_UID: "1000",
    VIRITURA_HOST_GID: "1001",
    VIRITURA_CACHE_IDENTITY: "linux-1000-1001",
  });
  assert.deepEqual(getHostUserEnvironment("win32", undefined, undefined), {
    VIRITURA_HOST_UID: "0",
    VIRITURA_HOST_GID: "0",
    VIRITURA_CACHE_IDENTITY: "win32-root",
  });
  assert.deepEqual(getHostUserEnvironment("darwin", 501, 20), {
    VIRITURA_HOST_UID: "0",
    VIRITURA_HOST_GID: "0",
    VIRITURA_CACHE_IDENTITY: "darwin-root",
  });
});

test("isolates writable caches by platform, Linux UID, and Linux GID", () => {
  const identity = (platform: NodeJS.Platform, uid?: number, gid?: number) =>
    getHostUserEnvironment(platform, uid, gid).VIRITURA_CACHE_IDENTITY;
  assert.equal(identity("linux", 1000, 1000), identity("linux", 1000, 1000));
  assert.equal(
    new Set([
      identity("linux", 1000, 1000),
      identity("linux", 1001, 1000),
      identity("linux", 1000, 1001),
      identity("linux", 0, 0),
      identity("win32"),
      identity("darwin", 501, 20),
    ]).size,
    6,
  );
  assert.throws(() => identity("linux", undefined, 1000), /UID and GID/);
  assert.throws(() => identity("linux", 1000, -1), /UID and GID/);
});

test("derives a stable DNS-safe worktree slug", () => {
  const slug = deriveSlug("/work/Viritura", "Feature/Add MIDI Widgets");
  assert.match(slug, /^feature-add-midi-widgets-[a-f0-9]{4}$/);
  assert.equal(slug, deriveSlug("/work/Viritura", "Feature/Add MIDI Widgets"));
  assert.match(deriveSlug("/work/My Checkout", "HEAD"), /^my-checkout-[a-f0-9]{4}$/);
});

test("normalizes and deduplicates stack profile aliases", () => {
  assert.deepEqual(getProfiles([]), ["app"]);
  assert.deepEqual(getProfiles(["core", "app", "web", "stories"]), ["app", "website", "storybook"]);
  assert.deepEqual(getProfiles(["editor-production", "editor"]), ["editor"]);
  assert.throws(() => getProfiles(["unknown"]), /Unknown stack target/);
});

test("builds WASM unless every target is backend-only", () => {
  assert.equal(needsWasm([]), true);
  assert.equal(needsWasm(["backend", "api"]), false);
  assert.equal(needsWasm(["backend", "editor"]), true);
});

test("production preview rejects the development WASM watcher before starting services", async () => {
  await assert.rejects(
    runStackCommand("watch", ["editor-production"], {
      async run() {
        throw new Error("No Git or Docker command should run for an invalid production watcher.");
      },
    }),
    /Production preview cannot use the development WASM watcher/,
  );
});
