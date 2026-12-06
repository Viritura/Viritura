import { expect, test, type Page } from "@playwright/test";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { installPaintProbe, settle, type PaintProbeWindow } from "./paintProbe";
import { GRID_BARS, GRID_PARTS, chooseScore, openStartCenter } from "./scoreFiles";

// Pitch-edit latency and view-switch first paint across a bars × parts grid of
// synthetic scores, plus view switches on the bundled samples. Opening times
// are not recorded here: the first paint after choosing a file can be a repaint
// of the previous score. scoreOpen.spec.ts measures opening.

const OUT_DIR = path.join(process.env.PERF_OUT ?? "test-results/perf-record", "scaling");
const SAMPLES = Number(process.env.PERF_SAMPLES ?? 10);
const WARMUPS = 3;
const QUIET_MS = 1_000;

test.use({ serviceWorkers: process.env.PERF_BLOCK_SW ? "block" : "allow" });

/** First painted frame after t0, and the last one once painting goes quiet. */
interface Phase {
  firstPaint: number;
  settled: number;
  paints: number;
}

test.beforeEach(async ({ page }) => {
  await installPaintProbe(page);
});

async function phase(page: Page, t0: number): Promise<Phase> {
  const handle = await page.waitForFunction(
    ({ start, quiet }) => {
      const paints = (window as PaintProbeWindow).__PAINTS__.filter((paint) => paint.start >= start);
      if (!paints.length || paints.some((paint) => paint.after === undefined)) return false;
      const last = paints.at(-1)!;
      if (performance.now() - last.after! < quiet) return false;
      return { firstPaint: paints[0]!.after! - start, settled: last.after! - start, paints: paints.length };
    },
    { start: t0, quiet: QUIET_MS },
    { timeout: 180_000, polling: 100 },
  );
  try {
    return (await handle.jsonValue()) as Phase;
  } finally {
    await handle.dispose();
  }
}

async function selectFirst(page: Page): Promise<void> {
  await page.locator('canvas[tabindex="0"]').focus();
  await page.keyboard.press("Home");
  await expect(page.getByText(/Selected:? event(?!s)/).first()).toBeVisible();
}

/** Trusted keydown to the first task after the frame that painted the edit. */
async function pitchEdit(page: Page, key: string): Promise<number> {
  await page.locator('canvas[tabindex="0"]').focus();
  await settle(page, 150);
  await page.evaluate(() => {
    (window as PaintProbeWindow).__KEY__ = undefined;
  });
  await page.keyboard.press(key);
  const handle = await page.waitForFunction(
    () => {
      const probe = window as PaintProbeWindow;
      const input = probe.__KEY__;
      if (!input?.trusted) return false;
      const paint = probe.__PAINTS__.find((entry) => entry.start >= input.time && entry.after !== undefined);
      return paint ? paint.after! - input.time : false;
    },
    undefined,
    { timeout: 30_000, polling: "raf" },
  );
  try {
    return (await handle.jsonValue()) as number;
  } finally {
    await handle.dispose();
  }
}

async function pitchSamples(page: Page): Promise<number[]> {
  const keys = ["Alt+ArrowUp", "Alt+ArrowDown"];
  for (let index = 0; index < WARMUPS; index += 1) await pitchEdit(page, keys[index % 2]!);
  const samples: number[] = [];
  for (let index = 0; index < SAMPLES; index += 1) samples.push(await pitchEdit(page, keys[index % 2]!));
  return samples;
}

async function switchView(page: Page, view: "Page" | "Horizon"): Promise<Phase> {
  const selector = page.getByRole("button", { name: "View mode", exact: true });
  await selector.focus();
  await page.keyboard.press("Enter");
  const option = page.getByRole("option", { name: view, exact: true });
  if (!(await option.isVisible())) await selector.dispatchEvent("click");
  await expect(option).toBeVisible();
  await settle(page, 150);
  const t0 = await page.evaluate(() => performance.now());
  await option.dispatchEvent("click");
  return phase(page, t0);
}

/** Opens `name` and waits until painting goes quiet. */
async function openScore(page: Page, name: string): Promise<void> {
  const t0 = await chooseScore(page, name, () => settle(page, 150));
  await expect(page.getByRole("application", { name: "Interactive music score" })).toBeVisible({ timeout: 180_000 });
  await phase(page, t0);
}

/**
 * The containerized preview serves the release WASM uncached, so every test
 * first cold-opens a tiny score and then opens its target warm.
 */
async function warmUp(page: Page): Promise<void> {
  await openScore(page, "grid-4x1");
  await openStartCenter(page);
}

async function save(name: string, data: unknown): Promise<void> {
  await mkdir(OUT_DIR, { recursive: true });
  await writeFile(path.join(OUT_DIR, `${name}.json`), `${JSON.stringify(data, null, 1)}\n`);
  console.log(`[perf-record] ${name}: ${JSON.stringify(data)}`);
}

for (const sample of ["rhapsody", "beethoven5"]) {
  test(`view switch: ${sample}`, async ({ page }) => {
    test.setTimeout(600_000);
    await warmUp(page);
    await openScore(page, sample);
    await selectFirst(page);
    const toPage: Phase[] = [];
    const toHorizon: Phase[] = [];
    for (let round = 0; round < 3; round += 1) {
      toPage.push(await switchView(page, "Page"));
      toHorizon.push(await switchView(page, "Horizon"));
    }
    await save(`sample-${sample}`, { toPage, toHorizon });
  });
}

for (const bars of GRID_BARS) {
  for (const parts of GRID_PARTS) {
    const name = `grid-${bars}x${parts}`;
    test(name, async ({ page }) => {
      test.setTimeout(900_000);
      await warmUp(page);
      await openScore(page, name);
      await selectFirst(page);
      const horizon = await pitchSamples(page);
      const toPage = await switchView(page, "Page");
      await selectFirst(page);
      const pageEdits = await pitchSamples(page);
      const toHorizon = await switchView(page, "Horizon");
      await save(name, { horizon, toPage, pageEdits, toHorizon });
    });
  }
}
