import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { idleTables, postFrameStage } from "./editIdle";
import { loadEditStages, type EditSample } from "./editStages";

const sample: EditSample = {
  entries: [{ name: "viritura:next-frame-after", start: 50, duration: 0 }],
  log: [
    { name: "viritura:worker-rpc", start: 1, duration: 30 },
    { name: "viritura:canvas-paint", start: 35, duration: 10 },
  ],
};

test("legacy samples keep their headline and do not acquire an inferred idle metric", () => {
  const root = mkdtempSync(path.join(os.tmpdir(), "viritura-idle-test-"));
  try {
    mkdirSync(path.join(root, "edits"));
    writeFileSync(path.join(root, "edits", "horizon-pitch.json"), JSON.stringify([sample]));
    assert.equal(loadEditStages(root).get("horizon-pitch")![0]!.total, 50);
    assert.deepEqual(idleTables(root, root), []);
    writeFileSync(
      path.join(root, "edits", "horizon-pitch.json"),
      JSON.stringify([
        { ...sample, idle: { end: 100, quietMs: 150 } },
        { ...sample, idle: { end: 200, quietMs: 150 } },
      ]),
    );
    assert.equal(loadEditStages(root).get("horizon-pitch")![0]!.total, 50);
    assert.match(idleTables(root, root)[0]![1]!, /150 \/ 200 \(2\)/);
  } finally {
    rmSync(root, { recursive: true });
  }
});

test("post-frame execution clips intervals and deduplicates re-recorded measures", () => {
  const measure = { name: "viritura:deferred-playback-timeline", start: 40, duration: 30 };
  assert.equal(
    postFrameStage(
      {
        ...sample,
        idle: { end: 65, quietMs: 150 },
        log: [...sample.log, measure, measure],
      },
      "playback-timeline",
    ),
    15,
  );
});
