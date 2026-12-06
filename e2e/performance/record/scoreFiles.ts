import { expect, type Page } from "@playwright/test";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";

/** Bars × parts grid used for the synthetic scaling scores. */
export const GRID_BARS = [4, 64, 510] as const;
export const GRID_PARTS = [1, 8, 33] as const;

const GRID_DIR = path.resolve(process.env.PERF_GRID_DIR ?? "test-results/perf-record/scores");
const SAMPLE_SCORES: Record<string, string> = {
  rhapsody: "apps/editor/public/scores/Rhapsody in Blue.mnx",
  beethoven5: "apps/editor/public/scores/beethoven-symphony-5-movement-1.mnx",
};
const STEPS = ["C", "D", "E", "F", "G", "A", "B"];

/** Every part is one treble staff of quarter notes, so layout cost scales only with bars and parts. */
function syntheticScore(bars: number, parts: number): unknown {
  const measures = Array.from({ length: bars }, (_, m) => ({
    barline: { type: m === bars - 1 ? "final" : "regular" },
    ...(m === 0 ? { time: { count: 4, unit: 4 } } : {}),
  }));
  const partList = Array.from({ length: parts }, (_, p) => ({
    id: `P${p + 1}`,
    name: `Part ${p + 1}`,
    measures: Array.from({ length: bars }, (_, m) => ({
      sequences: [
        {
          content: Array.from({ length: 4 }, (_, b) => {
            const id = `p${p}m${m}b${b}`;
            return {
              id: `e${id}`,
              duration: { base: "quarter" },
              notes: [{ id: `n${id}`, pitch: { step: STEPS[(m + b) % 7], octave: 4 + ((m + b) % 2) } }],
            };
          }),
        },
      ],
      ...(m === 0 ? { clefs: [{ clef: { sign: "G", staffPosition: -2 } }] } : {}),
    })),
  }));
  return { mnx: { version: 1 }, global: { measures }, parts: partList };
}

/** Resolves `grid-<bars>x<parts>`, `rhapsody` or `beethoven5` to an MNX file, writing grids on first use. */
function scoreFile(name: string): string {
  const sample = SAMPLE_SCORES[name];
  if (sample) return path.resolve(sample);
  const grid = /^grid-(\d+)x(\d+)$/.exec(name);
  if (!grid) throw new Error(`Unknown performance score "${name}"`);
  const file = path.join(GRID_DIR, `${name}.mnx`);
  if (!existsSync(file)) {
    mkdirSync(GRID_DIR, { recursive: true });
    writeFileSync(file, JSON.stringify(syntheticScore(Number(grid[1]), Number(grid[2]))));
  }
  return file;
}

export async function openStartCenter(page: Page): Promise<void> {
  await page
    .getByRole("menuitem", { name: "File" })
    .or(page.getByRole("button", { name: "File", exact: true }))
    .first()
    .click();
  await page.getByRole("menuitem", { name: "Start Center" }).click();
  await expect(page.getByRole("button", { name: "Open MNX file" })).toBeVisible();
}

/**
 * Opens `name` through the Start Center's file chooser. Returns
 * `performance.now()` taken after `beforeChoose` and just before the file is
 * handed to the page.
 */
export async function chooseScore(page: Page, name: string, beforeChoose: () => Promise<void>): Promise<number> {
  const chooser = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: "Open MNX file" }).click();
  const fileChooser = await chooser;
  await beforeChoose();
  const t0 = await page.evaluate(() => performance.now());
  await fileChooser.setFiles(scoreFile(name));
  return t0;
}
