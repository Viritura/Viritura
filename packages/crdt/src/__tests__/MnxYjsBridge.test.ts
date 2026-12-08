import { describe, expect, it } from "vitest";
import * as Y from "yjs";
import { LOCAL_WRITE_ORIGIN, REMOTE_WRITE_ORIGIN, MnxYjsBridge } from "../MnxYjsBridge";
import { applyPatchesToScore, CHORDS_PART_ID, patch } from "@viritura/core";
import { parseMnx, serializeMnx } from "@viritura/format";

const sampleScore = () =>
  JSON.stringify({
    mnx: { version: 1 },
    global: { measures: [{}] },
    parts: [{ measures: [{}] }],
  });

describe("MnxYjsBridge", () => {
  it("returns an empty string for a fresh doc", () => {
    const bridge = new MnxYjsBridge();
    expect(bridge.getMnxJson()).toBe("");
  });

  it("round-trips MNX JSON through structural sync", () => {
    const bridge = new MnxYjsBridge();
    const mnx = sampleScore();
    bridge.setMnxJson(mnx);
    expect(JSON.parse(bridge.getMnxJson())).toEqual(JSON.parse(mnx));
  });

  it("projects mixer patches to peers and persisted snapshots, including removal", () => {
    const a = new MnxYjsBridge();
    const b = new MnxYjsBridge();
    const reopened = new MnxYjsBridge();
    a.doc.on("update", (update: Uint8Array) => Y.applyUpdate(b.doc, update, "from-network"));
    const score = parseMnx({
      mnx: { version: 1 },
      global: { measures: [{}] },
      parts: [{ id: "flute", measures: [{ sequences: [] }] }],
    });
    a.setMnxJson(JSON.stringify(serializeMnx(score)));
    const settings = { channels: { [CHORDS_PART_ID]: { muted: true } }, masterVolume: 0.8 };
    const patches = [patch.setScoreExtension({ field: "mixer", value: settings })];
    const edited = applyPatchesToScore(score, patches);
    a.applyPatches(patches, edited, JSON.stringify(serializeMnx(edited)));
    expect(parseMnx(JSON.parse(b.getMnxJson())).mixer).toEqual(settings);
    Y.applyUpdate(reopened.doc, Y.encodeStateAsUpdate(a.doc));
    expect(parseMnx(JSON.parse(reopened.getMnxJson())).mixer).toEqual(settings);
    const clear = [patch.setScoreExtension({ field: "mixer", value: undefined })];
    const cleared = applyPatchesToScore(edited, clear);
    a.applyPatches(clear, cleared, JSON.stringify(serializeMnx(cleared)));
    expect(parseMnx(JSON.parse(b.getMnxJson())).mixer).toBeUndefined();
    a.doc.destroy();
    b.doc.destroy();
    reopened.doc.destroy();
  });

  it("no-ops when setting identical contents", () => {
    const bridge = new MnxYjsBridge();
    const mnx = sampleScore();
    bridge.setMnxJson(mnx);

    let updateCount = 0;
    bridge.doc.on("update", () => updateCount++);
    bridge.setMnxJson(mnx);
    expect(updateCount).toBe(0);
  });

  it("undoes only local Yjs changes while preserving remote fields", () => {
    const bridge = new MnxYjsBridge();
    const undo = new Y.UndoManager(bridge.doc.getMap("score"), {
      captureTimeout: 0,
      trackedOrigins: new Set([LOCAL_WRITE_ORIGIN]),
    });
    bridge.setMnxJson('{"title":"Initial","tempo":120}', { undoable: false });
    bridge.setMnxJson('{"title":"Local edit","tempo":120}');
    bridge.doc.transact(() => bridge.doc.getMap("score").set("tempo", 90), REMOTE_WRITE_ORIGIN);

    expect(undo.undoStack).toHaveLength(1);
    undo.undo();
    expect(JSON.parse(bridge.getMnxJson())).toEqual({ title: "Initial", tempo: 90 });
    undo.destroy();
    bridge.doc.destroy();
  });

  it("reports remote voice-content updates as patches without serializing the document", () => {
    const sender = new MnxYjsBridge();
    const receiver = new MnxYjsBridge();
    const score = parseMnx({
      mnx: { version: 1 },
      global: { measures: [{}] },
      parts: [
        {
          id: "flute",
          measures: [
            {
              sequences: [
                {
                  content: [
                    {
                      type: "event",
                      id: "event-1",
                      duration: { base: "quarter" },
                      notes: [{ id: "note-1", pitch: { step: "C", octave: 4 } }],
                    },
                  ],
                },
              ],
            },
          ],
        },
      ],
    });
    const initialJson = JSON.stringify(serializeMnx(score));
    sender.setMnxJson(initialJson, { undoable: false });
    Y.applyUpdate(receiver.doc, Y.encodeStateAsUpdate(sender.doc));
    sender.doc.on("update", (update: Uint8Array) => Y.applyUpdate(receiver.doc, update, REMOTE_WRITE_ORIGIN));

    const received: Array<{ mnxJson: string; patches?: readonly import("@viritura/core").ScorePatch[] }> = [];
    receiver.onRemoteUpdate((mnxJson, patches) => received.push({ mnxJson, patches }));
    const locator = {
      sequencePath: { partId: "flute", measureIndex: 0, voice: 0 },
      eventId: "event-1",
    };
    const patches = [patch.setNotePitch(locator, "note-1", { step: "D", octave: 4 })];
    const edited = applyPatchesToScore(score, patches);
    sender.applyPatches(patches, edited, JSON.stringify(serializeMnx(edited)));

    expect(received).toHaveLength(1);
    expect(received[0]?.mnxJson).toBe("");
    expect(received[0]?.patches).toMatchObject([
      {
        kind: "setSequenceContent",
        sequencePath: { partId: "flute", measureIndex: 0, voice: 0 },
      },
    ]);
    sender.doc.destroy();
    receiver.doc.destroy();
  });

  it("persists expression removal to peers and restores it with undo", () => {
    const a = new MnxYjsBridge();
    const b = new MnxYjsBridge();
    a.doc.on("update", (update: Uint8Array) => Y.applyUpdate(b.doc, update, "from-network"));
    const score = parseMnx({
      mnx: { version: 1 },
      global: { measures: [{}] },
      parts: [
        {
          id: "flute",
          measures: [
            {
              sequences: [],
              text: [
                { type: "expression", position: { fraction: [0, 1] }, text: [{ text: "dolce" }] },
                { type: "expression", position: { fraction: [0, 1] }, text: [{ text: "<copilot>done</copilot>" }] },
              ],
            },
          ],
        },
      ],
    });
    a.setMnxJson(JSON.stringify(serializeMnx(score)));
    const undo = new Y.UndoManager(a.doc.getMap("score"), { trackedOrigins: new Set([LOCAL_WRITE_ORIGIN]) });
    const patches = [patch.removeMeasureExpression({ partId: "flute", measureIndex: 0 }, 1)];
    const edited = applyPatchesToScore(score, patches);
    a.applyPatches(patches, edited, JSON.stringify(serializeMnx(edited)));
    expect(parseMnx(JSON.parse(b.getMnxJson()))).toEqual(edited);

    const reopened = new MnxYjsBridge();
    Y.applyUpdate(reopened.doc, Y.encodeStateAsUpdate(a.doc));
    expect(parseMnx(JSON.parse(reopened.getMnxJson()))).toEqual(edited);
    undo.undo();
    expect(parseMnx(JSON.parse(a.getMnxJson()))).toEqual(score);
    expect(parseMnx(JSON.parse(b.getMnxJson()))).toEqual(score);
    undo.destroy();
    a.doc.destroy();
    b.doc.destroy();
    reopened.doc.destroy();
  });

  it("propagates expression additions and replacements to peers", () => {
    const a = new MnxYjsBridge();
    const b = new MnxYjsBridge();
    a.doc.on("update", (update: Uint8Array) => Y.applyUpdate(b.doc, update, "from-network"));
    const score = parseMnx({
      mnx: { version: 1 },
      global: { measures: [{}] },
      parts: [{ id: "flute", measures: [{ sequences: [] }] }],
    });
    a.setMnxJson(JSON.stringify(serializeMnx(score)));
    const path = { partId: "flute", measureIndex: 0 };
    const expression = {
      type: "expression" as const,
      position: { fraction: [0, 1] as [number, number] },
      text: [{ text: "pizz." }],
    };
    const patches = [
      patch.addMeasureExpression(path, expression),
      patch.setMeasureExpression(path, 0, { ...expression, text: [{ text: "arco" }] }),
    ];
    const edited = applyPatchesToScore(score, structuredClone(patches));
    a.applyPatches(patches, edited, JSON.stringify(serializeMnx(edited)));
    expect(parseMnx(JSON.parse(b.getMnxJson()))).toEqual(edited);
    a.doc.destroy();
    b.doc.destroy();
  });

  it("does not fire onRemoteUpdate for local writes", () => {
    const bridge = new MnxYjsBridge();
    const received: string[] = [];
    bridge.onRemoteUpdate((mnx) => received.push(mnx));
    bridge.setMnxJson(JSON.stringify({ a: 1 }));
    bridge.setMnxJson(JSON.stringify({ a: 2 }));
    expect(received).toEqual([]);
  });

  it("fires onRemoteUpdate when a separate doc applies an update", () => {
    // Simulate the network: doc A writes, the update binary is shipped to
    // doc B, which applies it. Doc B's subscriber should see the new MNX.
    const a = new MnxYjsBridge();
    const b = new MnxYjsBridge();

    a.doc.on("update", (update: Uint8Array, origin: unknown) => {
      if (origin === LOCAL_WRITE_ORIGIN) {
        // Apply on B with a non-local origin so its subscriber treats it as remote.
        Y.applyUpdate(b.doc, update, "from-network");
      }
    });

    const received: string[] = [];
    b.onRemoteUpdate((mnx) => received.push(mnx));

    const payload = JSON.stringify({ measures: 4 });
    a.setMnxJson(payload);

    expect(received).toHaveLength(1);
    expect(JSON.parse(received[0]!)).toEqual({ measures: 4 });
    expect(JSON.parse(b.getMnxJson())).toEqual({ measures: 4 });
  });

  it("replaces existing contents on a subsequent setMnxJson", () => {
    const bridge = new MnxYjsBridge();
    bridge.setMnxJson(JSON.stringify({ a: 1, b: 2 }));
    bridge.setMnxJson(JSON.stringify({ c: 3 }));
    expect(JSON.parse(bridge.getMnxJson())).toEqual({ c: 3 });
  });

  it("emits compact deltas for small edits (no seed-chunk artifacts)", () => {
    // Validates the win from the Y.Text → structural-sync migration: a
    // one-field change on a populated doc must produce a tiny update
    // message, not anything resembling a re-seed of the whole doc.
    const bridge = new MnxYjsBridge();
    const seed = JSON.stringify({
      mnx: { version: 1 },
      parts: Array.from({ length: 20 }, () => ({
        measures: Array.from({ length: 50 }, () => ({ sequences: [] })),
      })),
    });
    bridge.setMnxJson(seed);
    const seededStateBytes = Y.encodeStateAsUpdate(bridge.doc).length;

    let editDeltaBytes = 0;
    bridge.doc.on("update", (u: Uint8Array) => {
      editDeltaBytes = u.length;
    });

    const edited = JSON.parse(seed) as { mnx: { version: number } };
    edited.mnx.version = 2;
    bridge.setMnxJson(JSON.stringify(edited));

    expect(editDeltaBytes).toBeGreaterThan(0);
    // The edit delta should be < 1% of the full state. (Reality is far
    // smaller — typically tens of bytes — but 1% gives plenty of slack
    // against Yjs framing changes.)
    expect(editDeltaBytes).toBeLessThan(seededStateBytes / 100);
  });

  it("supports concurrent edits to disjoint fields without single-writer interleaving", () => {
    // The Y.Text bridge produced JSON garbage when two peers wrote the
    // same Y.Text concurrently because the CRDT interleaved their
    // characters. Structural Y.Map projection eliminates that hazard:
    // edits to different fields touch different Y.Map slots and merge
    // cleanly.
    const a = new MnxYjsBridge();
    const b = new MnxYjsBridge();
    const initial = JSON.stringify({ tempo: 120, title: "" });
    a.setMnxJson(initial);
    Y.applyUpdate(b.doc, Y.encodeStateAsUpdate(a.doc));

    // A edits tempo, B edits title — concurrently, no exchange yet.
    a.setMnxJson(JSON.stringify({ tempo: 144, title: "" }));
    b.setMnxJson(JSON.stringify({ tempo: 120, title: "Allegro" }));

    // Exchange updates in both directions.
    Y.applyUpdate(b.doc, Y.encodeStateAsUpdate(a.doc));
    Y.applyUpdate(a.doc, Y.encodeStateAsUpdate(b.doc));

    // Both peers converge to the same state, with each field carrying
    // the most-recent value (Y.Map last-write-wins per key).
    const aFinal = JSON.parse(a.getMnxJson()) as Record<string, unknown>;
    const bFinal = JSON.parse(b.getMnxJson()) as Record<string, unknown>;
    expect(aFinal).toEqual(bFinal);
    expect(aFinal.tempo).toBe(144);
    expect(aFinal.title).toBe("Allegro");
  });
});
