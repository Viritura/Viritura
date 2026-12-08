import { expect, type Page } from "@playwright/test";

/** Opens Rhapsody in Blue from the Start Center at `url` and waits until its score is interactive. */
export async function openRhapsody(page: Page, url: string): Promise<void> {
  await page.goto(url, { waitUntil: "domcontentloaded" });
  await page.bringToFront();
  // The default sample is not Rhapsody; open it explicitly from the Start Center.
  await page.getByText("Rhapsody in Blue", { exact: true }).click();
  await expect(page).toHaveTitle(/^Rhapsody in Blue/, { timeout: 120_000 });
  await expect(page.getByRole("application", { name: "Interactive music score" })).toBeVisible({ timeout: 120_000 });
  await page.evaluate(() => document.fonts.ready);
}

// Engraving changes move glyphs, so probe for a notehead rather than relying
// on one fixed coordinate that may land on a beam or staff line.
export async function selectFirstEvent(page: Page): Promise<void> {
  const canvas = page.locator('canvas[tabindex="0"]');
  const selected = page.getByText(/Selected:? event(?!s)/).first();
  for (const [cx, cy] of [
    [1135, 451],
    [722, 436],
  ] as const) {
    for (const [dx, dy] of [
      [0, 0],
      [-3, 0],
      [3, 0],
      [0, -3],
      [0, 3],
    ] as const) {
      await canvas.click({ position: { x: cx + dx, y: cy + dy } });
      if (await selected.isVisible()) return;
    }
  }
  await expect(selected).toBeVisible();
}
