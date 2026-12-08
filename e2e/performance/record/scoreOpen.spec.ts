import { test, type Page } from "@playwright/test";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { installPaintProbe, type PaintProbeWindow } from "./paintProbe";
import { chooseScore, openStartCenter } from "./scoreFiles";

// Time to the first paint of an opened score: the first base-score paint after
// the worker returns the layout requested for that file. The first paint of
// anything is recorded too, because builds that keep the previous score on the
// canvas repaint it while the new one is laid out. Each round waits for the
// worker to go idle so a slow layout cannot leak into the next round.

const OUT_DIR = path.join(process.env.PERF_OUT ?? "test-results/perf-record", "open");
const SHOTS = Boolean(process.env.PERF_SHOTS);

test.use({ serviceWorkers: process.env.PERF_BLOCK_SW ? "block" : "allow" });

/** Milliseconds from choosing the file. */
interface OpenResult {
  anyPaint: number | null;
  layoutDone: number;
  layoutMs: number;
  layoutRpc: string;
  targetPaint: number;
  rpcs: string[];
}

test.beforeEach(async ({ page }) => {
  await installPaintProbe(page);
});

async function idle(page: Page): Promise<void> {
  await page.waitForFunction(
    () => {
      const probe = window as PaintProbeWindow;
      const now = performance.now();
      const pending = probe.__RPC__.some((rpc) => rpc.done === undefined && now - rpc.sent > 300);
      const lastPaint = probe.__PAINTS__.at(-1)?.after ?? 0;
      const lastLayout = Math.max(
        0,
        ...probe.__RPC__.filter((rpc) => rpc.name.includes("Layout")).map((rpc) => rpc.done ?? now),
      );
      return !pending && now - lastPaint > 1500 && now - lastLayout > 1500;
    },
    undefined,
    { timeout: 60_000, polling: 200 },
  );
}

async function openScore(page: Page, name: string, shot?: string): Promise<OpenResult> {
  const t0 = await chooseScore(page, name, () => page.waitForTimeout(300));
  if (shot) {
    await page.waitForFunction(
      (start) =>
        (window as PaintProbeWindow).__PAINTS__.some((paint) => paint.start >= start && paint.after !== undefined),
      t0,
      { timeout: 300_000, polling: 50 },
    );
    await page.screenshot({ path: path.join(OUT_DIR, `${shot}-anypaint.png`) });
  }
  const handle = await page.waitForFunction(
    (start) => {
      const probe = window as PaintProbeWindow;
      // Single-part documents use the part route; multi-part documents and
      // documents with score views use the full-score route.
      const layout = probe.__RPC__.find(
        (rpc) => rpc.sent >= start && /engineCompute(?:FullScore)?Layout(?:Binary)?$/.test(rpc.name),
      );
      if (layout?.done === undefined) return false;
      const done = layout.done;
      const target = probe.__PAINTS__.find((paint) => paint.start >= done - 50 && paint.after !== undefined);
      if (!target) return false;
      const any = probe.__PAINTS__.find((paint) => paint.start >= start && paint.after !== undefined);
      return {
        anyPaint: any ? any.after! - start : null,
        layoutDone: done - start,
        layoutMs: done - layout.sent,
        layoutRpc: layout.name,
        targetPaint: target.after! - start,
        rpcs: probe.__RPC__
          .filter((rpc) => rpc.sent >= start && (rpc.done ?? 0) - rpc.sent > 50)
          .map((rpc) => `${rpc.name} +${(rpc.sent - start).toFixed(0)} ${((rpc.done ?? NaN) - rpc.sent).toFixed(0)}ms`),
      };
    },
    t0,
    { timeout: 300_000, polling: 100 },
  );
  try {
    const result = (await handle.jsonValue()) as OpenResult;
    if (shot) await page.screenshot({ path: path.join(OUT_DIR, `${shot}-target.png`) });
    return result;
  } finally {
    await handle.dispose();
  }
}

for (const name of (process.env.PERF_OPEN_SCORES ?? "grid-510x33,rhapsody,grid-510x8").split(",").filter(Boolean)) {
  test(`open: ${name}`, async ({ page }) => {
    test.setTimeout(1_800_000);
    await mkdir(OUT_DIR, { recursive: true });
    // The first open pays the uncached WASM fetches; it is not reported.
    await openScore(page, "grid-4x1");
    const loads: OpenResult[] = [];
    for (let round = 0; round < Number(process.env.PERF_OPEN_REPEATS ?? 3); round += 1) {
      await idle(page);
      await openStartCenter(page);
      loads.push(await openScore(page, name, SHOTS ? `${name}-r${round}` : undefined));
      console.log(`[perf-record] ${name} open ${round + 1}: ${JSON.stringify(loads.at(-1))}`);
    }
    await writeFile(path.join(OUT_DIR, `target-${name}.json`), `${JSON.stringify({ loads }, null, 1)}\n`);
  });
}
