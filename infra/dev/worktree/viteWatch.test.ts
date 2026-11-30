import assert from "node:assert/strict";
import test from "node:test";
import { containerWatchOptions } from "../viteWatch.ts";

test("container watching uses native events only when requested", () => {
  assert.equal(containerWatchOptions(undefined, true), undefined);
  assert.equal(containerWatchOptions("editor.localhost", true)?.usePolling, false);
  assert.equal(containerWatchOptions("editor.localhost", false)?.usePolling, true);
});
