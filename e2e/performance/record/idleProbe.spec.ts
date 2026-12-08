import { expect, test } from "@playwright/test";
import { waitForEditIdle } from "./paintProbe";

test("idle probe waits for scheduled work beyond the quiet window", async ({ page }) => {
  await page.goto("about:blank");
  await page.setContent("<html><body>Idle probe</body></html>");
  const start = await page.evaluate(() => {
    performance.clearMarks();
    performance.clearMeasures();
    const start = performance.now();
    performance.mark("viritura:deferred-work", { detail: { pending: 1 } });
    setTimeout(() => {
      performance.clearMarks("viritura:deferred-work");
      performance.mark("viritura:deferred-work", { detail: { pending: 0 } });
    }, 250);
    return start;
  });
  const idle = await waitForEditIdle(page, start, start);
  expect(idle!.end).toBeGreaterThanOrEqual(249);
  expect(idle!.quietMs).toBe(150);
  expect(idle!.reason).toBe("marks-complete-and-quiet");
  const elapsed = await page.evaluate((start) => performance.now() - start, start);
  expect(elapsed).toBeGreaterThanOrEqual(idle!.end + 150);
});

test("idle probe leaves historical builds unmeasured", async ({ page }) => {
  await page.goto("about:blank");
  await page.setContent("<html><body>Legacy probe</body></html>");
  await page.evaluate(() => performance.clearMarks("viritura:deferred-work"));
  expect(await waitForEditIdle(page, 0, 0)).toBeUndefined();
});

test("idle probe includes an unmarked long task completed before observation", async ({ page }) => {
  await page.goto("about:blank");
  const start = await page.evaluate(() => {
    const start = performance.now();
    performance.mark("viritura:deferred-work", { detail: { pending: 0 } });
    setTimeout(() => {
      const end = performance.now() + 70;
      while (performance.now() < end) {
        /* simulate uninstrumented main-thread work */
      }
    }, 80);
    return start;
  });
  await page.waitForTimeout(200);
  const idle = await waitForEditIdle(page, start, start);
  expect(idle!.end).toBeGreaterThanOrEqual(149);
  expect(await page.evaluate((start) => performance.now() - start, start)).toBeGreaterThanOrEqual(idle!.end + 150);
});

test("idle probe fails explicitly rather than capping a hung job", async ({ page }) => {
  await page.goto("about:blank");
  const start = await page.evaluate(() => {
    performance.mark("viritura:deferred-work", { detail: { pending: 1 } });
    return performance.now();
  });
  await expect(waitForEditIdle(page, start, start)).rejects.toThrow(
    "Edit did not become idle: 1 deferred jobs pending",
  );
});
