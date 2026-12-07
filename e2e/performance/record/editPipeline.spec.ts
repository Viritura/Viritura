import { expect, test, type Page } from "@playwright/test";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { openRhapsody, selectFirstEvent } from "../rhapsodyScore";
import { settle, waitForEditIdle, type IdlePoint } from "./paintProbe";

// Records every viritura:* performance entry plus the worker's engine timings
// for each trusted edit on Rhapsody in Blue, so `pnpm perf:record` can
// attribute the keydown-to-presented-frame interval stage by stage.

interface ProofInput {
  time: number;
  eventTimeStamp: number;
  key: string;
  trusted: boolean;
}

interface TimelineEntry {
  name: string;
  type: string;
  start: number;
  duration: number;
}

interface RawSample {
  label: string;
  input: ProofInput;
  timeOrigin: number;
  entries: TimelineEntry[];
  log: TimelineEntry[];
  timings: unknown;
  metrics: unknown;
  idle?: IdlePoint;
}

const OUT_DIR = path.join(process.env.PERF_OUT ?? "test-results/perf-record", "edits");
const SAMPLES = Number(process.env.PERF_SAMPLES ?? 20);
const WARMUPS = 4;
const SELECTED_EVENT = /Selected:? event(?!s)/;

type ProbeWindow = typeof window & {
  __VIRITURA_PROOF_INPUT__?: ProofInput;
  __VIRITURA_ENTRY_LOG__?: (TimelineEntry & Record<string, unknown>)[];
  __VIRITURA_LAYOUT_TIMINGS__?: { worker?: { received?: number } };
  __VIRITURA_LAYOUT_METRICS__?: unknown;
  __MARK_AGNOSTIC__?: boolean;
};

async function resetProbe(page: Page): Promise<void> {
  await page.evaluate(() => {
    const probe = window as ProbeWindow;
    probe.__VIRITURA_PROOF_INPUT__ = undefined;
    probe.__VIRITURA_LAYOUT_TIMINGS__ = undefined;
    probe.__VIRITURA_LAYOUT_METRICS__ = undefined;
    if (probe.__VIRITURA_ENTRY_LOG__) probe.__VIRITURA_ENTRY_LOG__.length = 0;
    for (const entry of performance.getEntriesByType("measure")) {
      if (entry.name.startsWith("viritura:repaint-")) performance.clearMeasures(entry.name);
    }
  });
}

async function readSample(page: Page, label: string, timeout = 30_000): Promise<RawSample> {
  const handle = await page.waitForFunction(
    (sampleLabel) => {
      const probe = window as ProbeWindow;
      const input = probe.__VIRITURA_PROOF_INPUT__;
      if (!input) return false;
      const layout = performance.getEntriesByName("viritura:wasm-layout", "measure").at(-1);
      const paint = performance.getEntriesByName("viritura:base-score-paint", "measure").at(-1);
      const after = performance.getEntriesByName("viritura:next-frame-after", "mark").at(-1);
      // Older builds do not emit layout marks or worker timings for every edit;
      // there the first base-score paint after the input is accepted, and
      // `perf:record` moves the end point to the paint after the worker reply.
      const agnostic = Boolean(probe.__MARK_AGNOSTIC__);
      if (!paint || !after || paint.startTime < input.time) return false;
      if (!agnostic && (!layout || layout.startTime < input.time)) return false;
      if (layout && layout.startTime >= input.time && paint.startTime < layout.startTime + layout.duration - 0.01)
        return false;
      if (after.startTime < paint.startTime + paint.duration) return false;
      const timings = probe.__VIRITURA_LAYOUT_TIMINGS__;
      if (!agnostic && (!timings || !probe.__VIRITURA_LAYOUT_METRICS__)) return false;
      const received = timings?.worker?.received;
      if (!agnostic && received !== undefined && received - performance.timeOrigin < input.time - 1) return false;
      const entries = [...performance.getEntriesByType("mark"), ...performance.getEntriesByType("measure")]
        .filter((entry) => entry.name.startsWith("viritura:") && entry.startTime >= input.time - 1)
        .map((entry) => ({
          name: entry.name,
          type: entry.entryType,
          start: entry.startTime - input.time,
          duration: entry.duration,
        }))
        .sort((left, right) => left.start - right.start);
      return {
        label: sampleLabel,
        input,
        timeOrigin: performance.timeOrigin,
        entries,
        log: [],
        timings,
        metrics: probe.__VIRITURA_LAYOUT_METRICS__,
      };
    },
    label,
    { timeout },
  );
  let sample: RawSample;
  try {
    sample = (await handle.jsonValue()) as RawSample;
  } finally {
    await handle.dispose();
  }
  const frame = sample.entries.find((entry) => entry.name === "viritura:next-frame-after")!;
  sample.idle = await waitForEditIdle(page, sample.input.time, sample.input.time + frame.start);
  // Observer callbacks and any trailing repaint land after the first settled
  // frame; give them time before reading the complete per-edit log.
  if (!sample.idle) await page.waitForTimeout(400);
  sample.log = await page.evaluate((inputTime) => {
    const log = (window as ProbeWindow).__VIRITURA_ENTRY_LOG__ ?? [];
    return log
      .filter((entry) => entry.start >= inputTime - 1)
      .map((entry) => ({ ...entry, start: entry.start - inputTime }))
      .sort((left, right) => left.start - right.start);
  }, sample.input.time);
  return sample;
}

async function keyEdit(page: Page, key: string, timeout?: number): Promise<RawSample> {
  await page.locator('canvas[tabindex="0"]').focus();
  await settle(page, 120);
  await resetProbe(page);
  await page.keyboard.press(key);
  return readSample(page, key, timeout);
}

async function radialEdit(page: Page, shortcut: string, item: string): Promise<RawSample> {
  await page.locator('canvas[tabindex="0"]').focus();
  await page.keyboard.press(shortcut);
  const filter = page.getByPlaceholder(/Filter/);
  await expect(filter).toBeVisible();
  await filter.fill(item);
  await settle(page, 120);
  await resetProbe(page);
  await page.keyboard.press("Enter");
  return readSample(page, `${shortcut}:${item}`);
}

/** Writes a fresh note at the selected position and steps back onto it. */
async function writeNoteToDelete(page: Page): Promise<void> {
  await page.locator('canvas[tabindex="0"]').focus();
  await page.keyboard.press("N");
  await page.keyboard.press("A");
  await page.keyboard.press("Escape");
  // Leaving note input selects the event after the cursor.
  await page.keyboard.press("ArrowLeft");
  await settle(page, 120);
}

async function switchToPage(page: Page): Promise<void> {
  const selector = page.getByRole("button", { name: "View mode", exact: true });
  await selector.focus();
  await page.keyboard.press("Enter");
  const option = page.getByRole("option", { name: "Page", exact: true });
  if (!(await option.isVisible())) await selector.dispatchEvent("click");
  await option.dispatchEvent("click");
  await page.waitForTimeout(3_000);
  await expect(page.getByText(SELECTED_EVENT).first()).toBeVisible();
}

async function writeSamples(name: string, samples: RawSample[]): Promise<void> {
  await mkdir(OUT_DIR, { recursive: true });
  await writeFile(path.join(OUT_DIR, `${name}.json`), `${JSON.stringify(samples, null, 1)}\n`);
  console.log(`[perf-record] ${name}: ${samples.length} samples`);
}

/** Records marks, measures and long animation frames, and adds the end-point mark. */
function installEntryLog(): void {
  window.addEventListener(
    "keydown",
    (event) => {
      (window as ProbeWindow).__VIRITURA_PROOF_INPUT__ = {
        time: performance.now(),
        eventTimeStamp: event.timeStamp,
        key: event.key,
        trusted: event.isTrusted,
      };
    },
    true,
  );
  // The app does not emit an after-paint mark, so schedule one the same way
  // for every commit: the first task after the frame that painted the edit.
  const measure = performance.measure.bind(performance) as typeof performance.measure;
  performance.measure = ((name: string, ...rest: unknown[]) => {
    const result = (measure as (...args: unknown[]) => PerformanceMeasure)(name, ...rest);
    if (name === "viritura:base-score-paint") {
      requestAnimationFrame(() => {
        const channel = new MessageChannel();
        channel.port1.onmessage = () => {
          performance.clearMarks("viritura:next-frame-after");
          performance.mark("viritura:next-frame-after");
        };
        channel.port2.postMessage(null);
      });
    }
    return result;
  }) as typeof performance.measure;
  const log: (TimelineEntry & Record<string, unknown>)[] = [];
  (window as ProbeWindow).__VIRITURA_ENTRY_LOG__ = log;
  // Another headed window taking focus or occluding this one throttles frames
  // and idle callbacks; `perf:record` flags samples that saw such a change.
  const pageEvent = (name: string): void => {
    log.push({ name: `page:${name}`, type: "page", start: performance.now(), duration: 0 });
  };
  document.addEventListener("visibilitychange", () => pageEvent(document.visibilityState));
  window.addEventListener("blur", () => pageEvent("blur"));
  window.addEventListener("focus", () => pageEvent("focus"));
  new PerformanceObserver((list) => {
    for (const entry of list.getEntries()) {
      if (!entry.name.startsWith("viritura:")) continue;
      log.push({
        name: entry.name,
        type: entry.entryType,
        start: entry.startTime,
        duration: entry.duration,
        ...(entry.entryType === "mark" ? { detail: (entry as PerformanceMark).detail } : {}),
      });
    }
  }).observe({ entryTypes: ["mark", "measure"] });
  new PerformanceObserver((list) => {
    for (const entry of list.getEntries()) {
      log.push({ name: "longtask", type: entry.entryType, start: entry.startTime, duration: entry.duration });
    }
  }).observe({ type: "longtask" });
  try {
    // Discrete input handlers (for example the key release after an edit) can
    // occupy the main thread between the paint and the next frame.
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries() as (PerformanceEntry & Record<string, unknown>)[]) {
        log.push({
          name: `event:${entry.name}`,
          type: entry.entryType,
          start: entry.startTime,
          duration: entry.duration,
          processingStart: entry.processingStart,
          processingEnd: entry.processingEnd,
        });
      }
    }).observe({ type: "event", durationThreshold: 16, buffered: false } as PerformanceObserverInit);
  } catch {
    // Event Timing is Chromium-only.
  }
  try {
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries() as (PerformanceEntry & Record<string, unknown>)[]) {
        const scripts = (entry.scripts as (PerformanceEntry & Record<string, unknown>)[] | undefined) ?? [];
        log.push({
          name: "loaf",
          type: "loaf",
          start: entry.startTime,
          duration: entry.duration,
          renderStart: entry.renderStart,
          styleAndLayoutStart: entry.styleAndLayoutStart,
          blockingDuration: entry.blockingDuration,
          scripts: scripts.map((script) => ({
            invoker: script.invoker,
            invokerType: script.invokerType,
            fn: script.sourceFunctionName,
            url: script.sourceURL,
            charPosition: script.sourceCharPosition,
            start: script.startTime,
            duration: script.duration,
            forcedLayout: script.forcedStyleAndLayoutDuration,
          })),
        });
      }
    }).observe({ type: "long-animation-frame" });
  } catch {
    // Long Animation Frame timing is Chromium-only.
  }
}

test.beforeEach(async ({ page }) => {
  if (process.env.PERF_MARK_AGNOSTIC) {
    await page.addInitScript(() => {
      (window as ProbeWindow).__MARK_AGNOSTIC__ = true;
    });
  }
  await page.addInitScript(installEntryLog);
  await openRhapsody(page, "/?perf=1&layoutTiming");
  await page.waitForTimeout(1_500);
  await selectFirstEvent(page);
});

for (const view of (process.env.PERF_VIEWS ?? "horizon,page").split(",")) {
  const prepare = async (page: Page): Promise<void> => {
    if (view === "page") await switchToPage(page);
  };

  // Attribution only: tracing perturbs timing, so durations come from the
  // untraced scenarios and these traces only show where the time goes.
  test(`${view}: traced edits`, async ({ page, context }) => {
    test.skip(!process.env.PERF_TRACE, "set PERF_TRACE=1 to record attribution traces");
    test.setTimeout(600_000);
    await prepare(page);
    const cdp = await context.newCDPSession(page);
    const record = async (name: string, run: () => Promise<void>): Promise<void> => {
      const completed = new Promise<{ stream?: string }>((resolve) => cdp.once("Tracing.tracingComplete", resolve));
      await cdp.send("Tracing.start", {
        // PERF_TRACE_CATEGORIES swaps in a lighter set (for example compositor
        // and GPU only) when the CPU profiler would hide frame-pipeline stalls.
        categories:
          process.env.PERF_TRACE_CATEGORIES ??
          "devtools.timeline,blink.user_timing,v8.execute,disabled-by-default-v8.cpu_profiler,disabled-by-default-devtools.timeline",
        transferMode: "ReturnAsStream",
      });
      await run();
      await cdp.send("Tracing.end");
      const { stream } = await completed;
      if (!stream) throw new Error("Tracing.tracingComplete returned no stream");
      const chunks: Buffer[] = [];
      for (;;) {
        const chunk = await cdp.send("IO.read", { handle: stream, size: 1_048_576 });
        chunks.push(chunk.base64Encoded ? Buffer.from(chunk.data, "base64") : Buffer.from(chunk.data));
        if (chunk.eof) break;
      }
      await cdp.send("IO.close", { handle: stream });
      await mkdir(OUT_DIR, { recursive: true });
      await writeFile(path.join(OUT_DIR, `${view}-${name}.trace.json`), Buffer.concat(chunks));
    };
    const items = ["Staccato", "Tenuto"];
    for (let index = 0; index < 2; index += 1) await radialEdit(page, "Shift+A", items[index % 2]!);
    await record("articulation", async () => {
      for (let index = 0; index < 6; index += 1) await radialEdit(page, "Shift+A", items[index % 2]!);
    });
    await record("deletion", async () => {
      for (let index = 0; index < 6; index += 1) {
        await writeNoteToDelete(page);
        await keyEdit(page, "Delete", 6_000);
      }
    });
    await page.locator('canvas[tabindex="0"]').focus();
    await page.keyboard.press("N");
    await keyEdit(page, "A");
    await record("insertion", async () => {
      for (let index = 0; index < 6; index += 1) await keyEdit(page, "A");
    });
  });

  test(`${view}: articulation`, async ({ page }) => {
    await prepare(page);
    const items = ["Staccato", "Tenuto"];
    for (let index = 0; index < WARMUPS; index += 1) await radialEdit(page, "Shift+A", items[index % 2]!);
    const samples: RawSample[] = [];
    for (let index = 0; index < SAMPLES; index += 1) samples.push(await radialEdit(page, "Shift+A", items[index % 2]!));
    await writeSamples(`${view}-articulation`, samples);
    expect(samples.every((sample) => sample.input.trusted)).toBe(true);
  });

  test(`${view}: pitch`, async ({ page }) => {
    await prepare(page);
    const keys = ["Alt+ArrowUp", "Alt+ArrowDown"];
    for (let index = 0; index < WARMUPS; index += 1) await keyEdit(page, keys[index % 2]!);
    const samples: RawSample[] = [];
    for (let index = 0; index < SAMPLES; index += 1) samples.push(await keyEdit(page, keys[index % 2]!));
    await writeSamples(`${view}-pitch`, samples);
  });

  test(`${view}: insertion`, async ({ page }) => {
    await prepare(page);
    await page.locator('canvas[tabindex="0"]').focus();
    await page.keyboard.press("N");
    for (let index = 0; index < WARMUPS; index += 1) await keyEdit(page, "A");
    const samples: RawSample[] = [];
    for (let index = 0; index < SAMPLES; index += 1) samples.push(await keyEdit(page, "A"));
    await writeSamples(`${view}-insertion`, samples);
  });

  test(`${view}: deletion`, async ({ page }) => {
    await prepare(page);
    // Each cycle writes a fresh note and deletes it, so every sample removes a
    // real pitched event at the same location.
    const selected = page.getByText(SELECTED_EVENT).first();
    const samples: RawSample[] = [];
    const failures: string[] = [];
    for (let index = 0; index < WARMUPS + SAMPLES && failures.length < 6; index += 1) {
      await writeNoteToDelete(page);
      if (!(await selected.isVisible())) {
        failures.push(`cycle ${index}: no event selected after note input`);
        continue;
      }
      try {
        const sample = await keyEdit(page, "Delete", 6_000);
        if (index >= WARMUPS) samples.push(sample);
      } catch (error) {
        failures.push(`cycle ${index}: ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`);
      }
    }
    await writeSamples(`${view}-deletion`, samples);
    if (failures.length) console.log(`[perf-record] deletion failures: ${failures.join(" | ")}`);
    expect(samples.length).toBeGreaterThanOrEqual(Math.min(SAMPLES, 10));
  });
}
