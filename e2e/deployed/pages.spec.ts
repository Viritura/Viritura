import { expect, test } from "@playwright/test";

const WEBSITE_URL = process.env.VIRITURA_WEBSITE_URL ?? "https://viritura.com";

test("website homepage is available", async ({ page }) => {
  const response = await page.goto(WEBSITE_URL);
  expect(response?.ok()).toBe(true);
  await expect(
    page.getByRole("heading", { level: 1, name: "One score, from first note to final handoff." }),
  ).toBeVisible();
});

test("website homepage engraves the interactive condensing demo", async ({ page }) => {
  await page.goto(WEBSITE_URL);
  const demo = page.locator("#score-demo");
  await demo.scrollIntoViewIfNeeded();
  await expect(demo).toHaveAttribute("data-ready", "true", { timeout: 45_000 });
  await expect(demo.locator("canvas")).toBeVisible();
});

test("website homepage re-engraves the tablet preview at a custom staff size", async ({ page }) => {
  await page.goto(WEBSITE_URL);
  const staffSize = page.getByRole("slider", { name: "Reflowed staff size" });
  await staffSize.scrollIntoViewIfNeeded();
  const preview = page.locator(".responsive-notation-reflow");
  await expect(preview).toHaveAttribute("src", /^\/responsive-notation\/.+\.svg$/);
  await expect(async () => {
    await staffSize.press("Home");
    await expect(staffSize).toHaveAttribute("aria-valuetext", "4.0 mm", { timeout: 1_000 });
  }).toPass({ timeout: 15_000 });
  await expect(preview).toHaveAttribute("src", /^blob:/, { timeout: 45_000 });
  await expect.poll(() => preview.evaluate((image: HTMLImageElement) => image.naturalWidth)).toBeGreaterThan(0);
});

test("website documentation is available", async ({ page }) => {
  const response = await page.goto(`${WEBSITE_URL}/docs`);
  expect(response?.ok()).toBe(true);
  await expect(page).toHaveTitle(/Viritura/);
  await expect(page.getByRole("navigation", { name: "Documentation" }).first()).toBeVisible();
});

test("website MNX playground loads its engraving surface", async ({ page }) => {
  const response = await page.goto(`${WEBSITE_URL}/mnx/playground`);
  expect(response?.ok()).toBe(true);
  await expect(page.getByRole("heading", { level: 1, name: "Edit MNX and inspect the engraving" })).toBeVisible();
  await expect(page.getByRole("textbox", { name: "Editor content" })).toBeVisible({ timeout: 45_000 });
  await expect(page.getByRole("region", { name: "Live score preview" })).toBeVisible();
});
