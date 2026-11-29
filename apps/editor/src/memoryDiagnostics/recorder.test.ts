import { describe, expect, it } from "vitest";
import { MemoryRecorder, STALE_WORKER_SAMPLE_MS, type MemorySample } from "./recorder";

const MIB = 1024 * 1024;
const INITIAL: MemorySample = {
  timestamp: 0,
  uptimeMs: 5000,
  heapUsedBytes: 100 * MIB,
  heapLimitBytes: 4096 * MIB,
  mainWasmBytes: 32 * MIB,
  workerWasmBytes: 64 * MIB,
  workerSampleAgeMs: 0,
  liveSynths: 0,
  soundBankBytes: 0,
  playbackStatus: "stopped",
  zoom: 1,
  canvasCount: 1,
  canvasPixelBytes: 1024,
  parts: 1,
  measures: 4,
  mnxCharacters: 1000,
  dirty: false,
  documentGeneration: 1,
  tilesCached: 2,
  tilesRendered: 0,
  retainedTileBytes: 1024,
  renderCommandCount: 200,
  layoutMs: 20,
  serializeMs: 1,
  hidden: false,
};

describe("memory pressure recorder", () => {
  it.each([
    { heapUsedBytes: 1536 * MIB },
    { heapUsedBytes: 400 * MIB, heapLimitBytes: 500 * MIB },
    { mainWasmBytes: 1536 * MIB },
    { workerWasmBytes: 1536 * MIB },
  ])("requires sustained pressure and rate limits warnings: %o", (overrides) => {
    const recorder = new MemoryRecorder("test-build");
    const high = { ...INITIAL, ...overrides };
    expect(recorder.sample(high)).toBeNull();
    expect(recorder.sample({ ...high, timestamp: 10000 })).toBeNull();
    expect(recorder.sample({ ...high, timestamp: 20000 })?.reason).toBe("high-memory");
    expect(recorder.sample({ ...high, timestamp: 30000 })).toBeNull();
    expect(recorder.sample({ ...high, timestamp: 320000 })?.reason).toBe("high-memory");
  });

  it("treats large-score working sets below the absolute limits as normal", () => {
    const recorder = new MemoryRecorder("test");
    for (let index = 0; index < 60; index++) {
      const sawtooth = index % 2 === 0 ? 410 : 460;
      expect(
        recorder.sample({
          ...INITIAL,
          timestamp: index * 10000,
          heapUsedBytes: sawtooth * MIB,
          workerWasmBytes: 523 * MIB,
        }),
      ).toBeNull();
    }
  });

  it.each([false, true])("ignores settled initial layout growth (document switch: %s)", (switchDocument) => {
    const recorder = new MemoryRecorder("test");
    if (switchDocument) recorder.sample({ ...INITIAL, timestamp: -10000, documentGeneration: 0 });
    // Reproduces the reported 31-part, 269-measure score's initial load.
    const heaps = [408030108, 620154123, 402732773, 402428949];
    for (let index = 0; index < 60; index++) {
      expect(
        recorder.sample({
          ...INITIAL,
          timestamp: index * 10000,
          parts: 31,
          measures: 269,
          heapUsedBytes: heaps[index] ?? 404173510,
          mainWasmBytes: 3538944,
          workerWasmBytes: index === 0 ? 3538944 : 427098112,
          workerSampleAgeMs: 9347,
        }),
      ).toBeNull();
    }
  });

  it("resets the sustained-pressure count after a transient spike", () => {
    const recorder = new MemoryRecorder("test");
    recorder.sample({ ...INITIAL, heapUsedBytes: 1600 * MIB });
    recorder.sample({ ...INITIAL, timestamp: 10000 });
    expect(recorder.sample({ ...INITIAL, timestamp: 20000, heapUsedBytes: 1600 * MIB })).toBeNull();
    expect(recorder.sample({ ...INITIAL, timestamp: 30000, heapUsedBytes: 1600 * MIB })).toBeNull();
  });

  it.each([
    { before: 1535, after: 1535, limit: 4096 },
    { before: 400, after: 400, limit: 501 },
    { before: 300, after: 428, limit: 4096 },
    { before: 200, after: 327, limit: 4096 },
  ])("does not warn just below pressure or growth thresholds: %o", ({ before, after, limit }) => {
    const recorder = new MemoryRecorder("test");
    recorder.sample({ ...INITIAL, heapUsedBytes: before * MIB, heapLimitBytes: limit * MIB });
    recorder.sample({ ...INITIAL, timestamp: 120000, heapUsedBytes: before * MIB, heapLimitBytes: limit * MIB });
    for (let index = 13; index <= 24; index++) {
      expect(
        recorder.sample({
          ...INITIAL,
          timestamp: index * 10000,
          heapUsedBytes: after * MIB,
          heapLimitBytes: limit * MIB,
        }),
      ).toBeNull();
    }
  });

  it.each(["heapUsedBytes", "mainWasmBytes", "workerWasmBytes"] as const)(
    "detects growth in %s over two minutes after the initial load window",
    (key) => {
      const recorder = new MemoryRecorder("test");
      recorder.sample({ ...INITIAL, [key]: 256 * MIB });
      expect(recorder.sample({ ...INITIAL, timestamp: 120000, [key]: 256 * MIB })).toBeNull();
      expect(recorder.sample({ ...INITIAL, timestamp: 239999, [key]: 384 * MIB })).toBeNull();
      const incident = recorder.sample({ ...INITIAL, timestamp: 240000, [key]: 384 * MIB });
      if (key === "heapUsedBytes") {
        expect(incident).toBeNull();
        expect(recorder.sample({ ...INITIAL, timestamp: 250000, [key]: 384 * MIB })).toBeNull();
        expect(recorder.sample({ ...INITIAL, timestamp: 260000, [key]: 384 * MIB })?.reason).toBe("rapid-growth");
      } else {
        expect(incident?.reason).toBe("rapid-growth");
      }
    },
  );

  it("does not warn for isolated heap spikes around large-score editing and playback", () => {
    const recorder = new MemoryRecorder("test");
    recorder.sample({ ...INITIAL, heapUsedBytes: 450 * MIB });
    recorder.sample({ ...INITIAL, timestamp: 120000, heapUsedBytes: 450 * MIB });
    // Mirrors the diagnostic's recovered editing spike and subsequent playback spike.
    const heaps = [744, 450, 1000, 470, 1000, 1000, 470];
    heaps.forEach((heap, index) => {
      expect(recorder.sample({ ...INITIAL, timestamp: 240000 + index * 10000, heapUsedBytes: heap * MIB })).toBeNull();
    });
  });

  it("resets rapid heap confirmation when the heap reading is unavailable", () => {
    const recorder = new MemoryRecorder("test");
    recorder.sample({ ...INITIAL, heapUsedBytes: 256 * MIB });
    recorder.sample({ ...INITIAL, timestamp: 120000, heapUsedBytes: 256 * MIB });
    const heaps = [384, 384, null, 384, 384, 384];
    const incidents = heaps.map((heap, index) =>
      recorder.sample({
        ...INITIAL,
        timestamp: 240000 + index * 10000,
        heapUsedBytes: heap === null ? null : heap * MIB,
      }),
    );
    expect(incidents.slice(0, -1).every((incident) => incident === null)).toBe(true);
    expect(incidents.at(-1)?.reason).toBe("rapid-growth");
  });

  it("ignores a recycled layout worker regrowing to the document's working set", () => {
    const recorder = new MemoryRecorder("test");
    // Mirrors a large orchestral score: the worker reaches ~360 MiB, is
    // recreated by a canvas remount, then regrows on its first layout.
    const readings = [3.375, 359, 359, 359, null, ...Array<number>(26).fill(3.375), 216];
    readings.forEach((worker, index) => {
      expect(
        recorder.sample({
          ...INITIAL,
          timestamp: index * 10000,
          heapUsedBytes: 400 * MIB,
          workerWasmBytes: worker === null ? null : worker * MIB,
          workerSampleAgeMs: worker === null ? null : 0,
        }),
      ).toBeNull();
    });
  });

  it("still detects a recycled worker growing well past its predecessor's peak", () => {
    const recorder = new MemoryRecorder("test");
    const readings = [...Array<number>(14).fill(256), ...Array<number>(12).fill(4), 640];
    const reasons = readings.map(
      (worker, index) =>
        recorder.sample({ ...INITIAL, timestamp: index * 10000, workerWasmBytes: worker * MIB })?.reason,
    );
    expect(reasons.at(-1)).toBe("rapid-growth");
  });

  it("ignores stale worker readings for pressure and growth", () => {
    const stale = STALE_WORKER_SAMPLE_MS + 1;
    const pressure = new MemoryRecorder("test");
    for (let index = 0; index < 6; index++) {
      expect(
        pressure.sample({
          ...INITIAL,
          timestamp: index * 10000,
          workerWasmBytes: 2048 * MIB,
          workerSampleAgeMs: stale,
        }),
      ).toBeNull();
    }
    const growth = new MemoryRecorder("test");
    growth.sample({ ...INITIAL, workerWasmBytes: 256 * MIB });
    growth.sample({ ...INITIAL, timestamp: 120000, workerWasmBytes: 256 * MIB });
    expect(
      growth.sample({ ...INITIAL, timestamp: 240000, workerWasmBytes: 512 * MIB, workerSampleAgeMs: stale }),
    ).toBeNull();
  });

  it("detects slow growth above the document's post-load floor", () => {
    const recorder = new MemoryRecorder("test");
    let reason: string | undefined;
    let heapMiB = 400;
    for (let index = 0; index < 120 && !reason; index++) {
      // Stay flat through the load window, then leak ~51 MiB per minute: never
      // 128 MiB within two minutes, but 512 MiB above the floor within ~10.
      if (index > 12) heapMiB += 8.5;
      reason = recorder.sample({ ...INITIAL, timestamp: index * 10000, heapUsedBytes: heapMiB * MIB })?.reason;
    }
    expect(reason).toBe("sustained-growth");
    expect(heapMiB).toBeGreaterThanOrEqual(912);
    expect(heapMiB).toBeLessThan(1536);
  });

  it("does not mistake document switches or unsupported readings for growth", () => {
    const recorder = new MemoryRecorder("test");
    recorder.sample(INITIAL);
    expect(
      recorder.sample({
        ...INITIAL,
        timestamp: 120000,
        documentGeneration: 2,
        heapUsedBytes: 300 * MIB,
      }),
    ).toBeNull();
    const unavailable = new MemoryRecorder("test");
    for (let index = 0; index < 70; index++) {
      expect(
        unavailable.sample({
          ...INITIAL,
          timestamp: index * 10000,
          heapUsedBytes: null,
          heapLimitBytes: null,
          mainWasmBytes: null,
          workerWasmBytes: null,
        }),
      ).toBeNull();
    }
  });

  it("records numeric document and zoom markers alongside explicit events", () => {
    const recorder = new MemoryRecorder("test", Date.UTC(2026, 0, 1));
    recorder.sample(INITIAL);
    recorder.mark("playing", 5000);
    recorder.sample({ ...INITIAL, timestamp: 10000, documentGeneration: 2, zoom: 1.5 });
    const report = recorder.report("manual");
    expect(report.pageLoadedAt).toBe("2026-01-01T00:00:00.000Z");
    expect(report.markers).toEqual([
      { timestamp: 5000, kind: "playing" },
      { timestamp: 10000, kind: "document", value: 2 },
      { timestamp: 10000, kind: "zoom", value: 1.5 },
    ]);
  });

  it("bounds history and markers without changing an already captured incident", () => {
    const recorder = new MemoryRecorder("test");
    for (let index = 0; index < 3; index++) {
      recorder.sample({ ...INITIAL, timestamp: index * 10000, heapUsedBytes: 1600 * MIB });
    }
    const incident = recorder.report("high-memory");
    for (let index = 3; index < 1000; index++) {
      recorder.mark(index % 2 ? "playing" : "stopped", index * 10000);
      recorder.sample({ ...INITIAL, timestamp: index * 10000, zoom: 1 + (index % 7) / 10 });
    }
    expect(incident.samples).toHaveLength(3);
    expect(incident.markers).toHaveLength(0);
    const report = recorder.report("manual");
    expect(report.samples).toHaveLength(60);
    expect(report.samples[0]?.timestamp).toBe(9400000);
    expect(report.markers).toHaveLength(40);
    expect(report.markers.at(-1)?.timestamp).toBe(9990000);
    expect(JSON.stringify(report).length).toBeLessThan(128 * 1024);
  });
});
