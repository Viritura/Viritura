import type { Page } from "@playwright/test";

/** One `viritura:base-score-paint`, with the first task after the frame that presented it. */
export interface Paint {
  start: number;
  end: number;
  after?: number;
}

/** One request/response round trip to the layout worker. */
export interface Rpc {
  name: string;
  sent: number;
  done?: number;
}

export type PaintProbeWindow = typeof window & {
  __PAINTS__: Paint[];
  __RPC__: Rpc[];
  __KEY__?: { time: number; trusted: boolean };
};

/**
 * Records score paints, worker round trips and the latest trusted keydown,
 * using only marks that every measured commit emits. It forces the file-input
 * fallback so Playwright's file chooser can open scores, then loads the editor
 * with `?perf=1&layoutTiming`.
 */
export async function installPaintProbe(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const probe = window as PaintProbeWindow;
    probe.__PAINTS__ = [];
    probe.__RPC__ = [];
    Object.defineProperty(window, "showOpenFilePicker", { value: undefined, configurable: true });
    window.addEventListener(
      "keydown",
      (event) => {
        probe.__KEY__ = { time: performance.now(), trusted: event.isTrusted };
      },
      true,
    );
    const pending = new Map<string, Rpc>();
    const hooked = new WeakSet<Worker>();
    const postMessage = Worker.prototype.postMessage;
    Worker.prototype.postMessage = function (this: Worker, message: unknown, ...rest: unknown[]) {
      const request = message as { id?: unknown; type?: string; path?: string[] } | null;
      if (request && typeof request.id === "string") {
        const rpc: Rpc = { name: `${request.type}:${(request.path ?? []).join(".")}`, sent: performance.now() };
        pending.set(request.id, rpc);
        probe.__RPC__.push(rpc);
        if (!hooked.has(this)) {
          hooked.add(this);
          this.addEventListener("message", (event) => {
            const id = (event.data as { id?: unknown } | null)?.id;
            const rpc = typeof id === "string" ? pending.get(id) : undefined;
            if (!rpc || typeof id !== "string") return;
            pending.delete(id);
            rpc.done = performance.now();
          });
        }
      }
      return (postMessage as (...args: unknown[]) => void).call(this, message, ...rest);
    } as typeof Worker.prototype.postMessage;
    const measure = performance.measure.bind(performance) as (...args: unknown[]) => PerformanceMeasure;
    performance.measure = ((name: string, ...rest: unknown[]) => {
      const result = measure(name, ...rest);
      // measurePerformance re-records each interval once; keep one entry.
      if (name === "viritura:base-score-paint" && probe.__PAINTS__.at(-1)?.start !== result.startTime) {
        const paint: Paint = { start: result.startTime, end: result.startTime + result.duration };
        probe.__PAINTS__.push(paint);
        requestAnimationFrame(() => {
          const channel = new MessageChannel();
          channel.port1.onmessage = () => {
            paint.after = performance.now();
          };
          channel.port2.postMessage(null);
        });
      }
      return result;
    }) as typeof performance.measure;
  });
  await page.goto("/?perf=1&layoutTiming", { waitUntil: "domcontentloaded" });
  await page.bringToFront();
  await page.evaluate(() => document.fonts.ready);
}

/** Waits for an idle callback, then a short quiet period, so queued work does not leak into the next sample. */
export async function settle(page: Page, quietMs: number): Promise<void> {
  await page.evaluate(() => new Promise<void>((resolve) => requestIdleCallback(() => resolve(), { timeout: 500 })));
  await page.waitForTimeout(quietMs);
}

export interface IdlePoint {
  /** Relative to keydown; excludes the confirming quiet window. */
  end: number;
  quietMs: number;
  reason: "marks-complete-and-quiet";
}

/** Explicitly queued app work must drain before a long-task-free quiet window. */
export async function waitForEditIdle(
  page: Page,
  inputTime: number,
  frameTime: number,
): Promise<IdlePoint | undefined> {
  return page.evaluate(
    async ({ inputTime, frameTime }) => {
      const quietMs = 150;
      const deadline = performance.now() + 30_000;
      const marker = "viritura:deferred-work";
      // Historical builds have no queued-work accounting. Do not report a
      // heuristic number under the same metric as instrumented builds.
      if (!performance.getEntriesByName(marker).length) return undefined;
      let lastActivity = frameTime;
      const observer = new PerformanceObserver((list) => {
        for (const entry of list.getEntries()) {
          if (entry.entryType === "longtask" || entry.name.startsWith("viritura:")) {
            if (entry.startTime + entry.duration >= inputTime) {
              lastActivity = Math.max(lastActivity, entry.startTime + entry.duration);
            }
          }
        }
      });
      observer.observe({ entryTypes: ["mark", "measure"] });
      const longTasks = new PerformanceObserver((list) => {
        for (const entry of list.getEntries()) {
          if (entry.startTime + entry.duration >= inputTime) {
            lastActivity = Math.max(lastActivity, entry.startTime + entry.duration);
          }
        }
      });
      longTasks.observe({ type: "longtask", buffered: true });
      try {
        for (;;) {
          for (const entry of longTasks.takeRecords()) {
            if (entry.startTime + entry.duration >= inputTime) {
              lastActivity = Math.max(lastActivity, entry.startTime + entry.duration);
            }
          }
          for (const entry of [...performance.getEntriesByType("mark"), ...performance.getEntriesByType("measure")]) {
            if (entry.name.startsWith("viritura:") && entry.startTime >= inputTime) {
              lastActivity = Math.max(lastActivity, entry.startTime + entry.duration);
            }
          }
          const latest = performance.getEntriesByName(marker, "mark").at(-1) as PerformanceMark;
          const pending = (latest.detail as { pending: number }).pending;
          if (pending === 0 && performance.now() - lastActivity >= quietMs) {
            return { end: lastActivity - inputTime, quietMs, reason: "marks-complete-and-quiet" as const };
          }
          if (performance.now() >= deadline)
            throw new Error(`Edit did not become idle: ${pending} deferred jobs pending`);
          await new Promise<void>((resolve) => setTimeout(resolve, 25));
        }
      } finally {
        observer.disconnect();
        longTasks.disconnect();
      }
    },
    { inputTime, frameTime },
  );
}
