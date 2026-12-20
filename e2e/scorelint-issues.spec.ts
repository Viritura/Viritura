import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { expect, test, type Page } from "@playwright/test";

// Scorelint reports one rhythm/strong-boundary finding on measure 3's dotted-half rest,
// and some rules in its coverage are not checked for this score.
const FIXTURE = readFileSync(resolve("mnx/fixtures/notation/glissando-repeat-return.mnx"), "utf8");

interface LintEvent {
  revision: number;
  kind: string;
}

declare global {
  interface Window {
    scorelintEvents: LintEvent[];
  }
}

async function openOfflineEditor(page: Page, appOrigin: string): Promise<string[]> {
  const wasmOrigins: string[] = [];
  await page.context().route("**/*", (route) => {
    const url = new URL(route.request().url());
    const local = url.origin === appOrigin && !/^\/(?:api|__test-api)(?:\/|$)/.test(url.pathname);
    return local ? route.continue() : route.abort("internetdisconnected");
  });
  page.context().on("response", (response) => {
    if (response.url().includes("scorelint_wasm_bg") && response.ok()) wasmOrigins.push(new URL(response.url()).origin);
  });
  await page.addInitScript(() => {
    Reflect.deleteProperty(window, "showOpenFilePicker");
    window.localStorage.setItem("viritura.startCenter.suppress", "1");
    window.scorelintEvents = [];
    const post = Worker.prototype.postMessage;
    Worker.prototype.postMessage = function (this: Worker, request: unknown, ...rest: [StructuredSerializeOptions?]) {
      const data = request as { revision?: unknown; source?: unknown } | null;
      if (typeof data?.revision === "number" && typeof data.source === "string") {
        const revision = data.revision;
        window.scorelintEvents.push({ revision, kind: "request" });
        const listener = (event: MessageEvent<{ revision?: number; kind?: string }>) => {
          if (event.data?.revision !== revision) return;
          window.scorelintEvents.push({ revision, kind: event.data.kind ?? "unknown" });
          this.removeEventListener("message", listener);
        };
        this.addEventListener("message", listener);
      }
      return post.call(this, request, ...rest);
    };
  });
  await page.goto("/");
  await expect(page.locator('canvas[tabindex="0"]')).toBeVisible({ timeout: 45_000 });
  return wasmOrigins;
}

async function openScore(page: Page, source = FIXTURE): Promise<void> {
  const chooser = page.waitForEvent("filechooser");
  await page.keyboard.press("ControlOrMeta+Shift+O");
  await (await chooser).setFiles({ name: "Scorelint.mnx", mimeType: "application/json", buffer: Buffer.from(source) });
  await expect(page.getByText("Laying out score")).toHaveCount(0, { timeout: 45_000 });
}

function latestRevision(page: Page): Promise<number> {
  return page.evaluate(() => Math.max(...window.scorelintEvents.map((event) => event.revision)));
}

test("checks the live score offline and refreshes Issues after an unsaved edit", async ({ page, baseURL }) => {
  const appOrigin = new URL(baseURL ?? "http://localhost:5173").origin;
  const wasmOrigins = await openOfflineEditor(page, appOrigin);
  await openScore(page);

  await page.getByRole("button", { name: "Write", exact: true }).click();
  const toggle = page.getByRole("button", { name: /^Issues(?: \(\d+\))?$/ });
  await expect(toggle).toHaveText("Issues (1)", { timeout: 30_000 });
  expect(wasmOrigins.length).toBeGreaterThan(0);
  expect(new Set(wasmOrigins)).toEqual(new Set([appOrigin]));
  await toggle.click();

  const panel = page.locator('[data-workspace-panel="scorelint-issues"]');
  await expect(panel.getByRole("status").first()).toHaveText("1 finding");
  const coverage = panel.getByRole("button", { name: /^Coverage: .*[1-9]\d* not checked/ });
  await expect(coverage).toHaveAttribute("aria-expanded", "false");
  await coverage.click();
  await expect(panel.getByRole("heading", { name: /^Not checked/ })).toBeVisible();
  await expect(panel).toContainText("External plug-ins and native-only checks are not checked in this editor.");

  await panel.getByRole("button", { name: /m\.3\b/ }).click();
  const details = panel.getByRole("region", { name: "Finding details" });
  await expect(details.getByRole("heading", { name: "rhythm/strong-boundary" })).toBeVisible();
  await expect(details).toContainText("Info");
  await expect(details).toContainText("Piano · Measure 3");
  await expect(details).toContainText("This rest hides the beat grouping");
  await expect(details).toContainText("conventional rest grouping");
  await expect(details.getByRole("status")).toHaveCount(0);
  // The jump selects the finding's measure, so the selection filter keeps it.
  const selectionFilter = panel.getByRole("button", { name: "In selection" });
  await selectionFilter.click();
  await expect(selectionFilter).toHaveAttribute("aria-pressed", "true");
  await expect(panel.getByRole("button", { name: /m\.3\b/ })).toBeVisible();
  await selectionFilter.click();

  const before = await latestRevision(page);
  // Clearing every bar leaves whole-measure rests with no beat-grouping issue.
  await page.locator('canvas[tabindex="0"]').focus();
  await page.keyboard.press("ControlOrMeta+A");
  await page.keyboard.press("Delete");
  await expect(toggle).toHaveText("Issues (0)", { timeout: 30_000 });
  await expect(panel).toContainText("No findings from the checks that ran. Check coverage for what was not checked.");

  const events = await page.evaluate(() => window.scorelintEvents);
  const latest = Math.max(...events.map((event) => event.revision));
  expect(latest).toBeGreaterThan(before);
  expect(events).toContainEqual({ revision: latest, kind: "report" });

  await page.getByRole("button", { name: "Engrave", exact: true }).click();
  await expect(panel).toBeVisible();
  await expect(page.getByRole("button", { name: "Issues (0)" })).toHaveAttribute("aria-pressed", "true");
});

test("Delete right after jumping to a finding edits the selected note", async ({ page, baseURL }) => {
  // Scorelint flags measure 2's Db5 for accidental churn; deleting that note removes the finding.
  const source = readFileSync(resolve("mnx/upstream/examples/accidentals.mnx"), "utf8");
  await openOfflineEditor(page, new URL(baseURL ?? "http://localhost:5173").origin);
  await openScore(page, source);
  await page.getByRole("button", { name: "Write", exact: true }).click();
  const toggle = page.getByRole("button", { name: /^Issues(?: \(\d+\))?$/ });
  await expect(toggle).toHaveText("Issues (1)", { timeout: 30_000 });
  await toggle.click();

  const panel = page.locator('[data-workspace-panel="scorelint-issues"]');
  const finding = panel.getByRole("button", { name: /m\.2\b/ });
  const jumpRevision = await latestRevision(page);
  await finding.click();
  const details = panel.getByRole("region", { name: "Finding details" });
  await expect(details.getByRole("heading", { name: "spelling/accidental-churn" })).toBeVisible();
  await expect(details.getByRole("status")).toHaveCount(0);

  await page.keyboard.press("Delete");
  await expect.poll(() => latestRevision(page)).toBeGreaterThan(jumpRevision);
  await expect(toggle).toHaveText("Issues (0)", { timeout: 30_000 });
});

async function openIssuesFor(page: Page, baseURL: string | undefined, file: string, count: number) {
  await openOfflineEditor(page, new URL(baseURL ?? "http://localhost:5173").origin);
  await openScore(page, readFileSync(resolve(file), "utf8"));
  await page.getByRole("button", { name: "Write", exact: true }).click();
  const toggle = page.getByRole("button", { name: /^Issues(?: \(\d+\))?$/ });
  await expect(toggle).toHaveText(`Issues (${count})`, { timeout: 30_000 });
  await toggle.click();
  const panel = page.locator('[data-workspace-panel="scorelint-issues"]');
  await expect(panel.getByText("Preparing proposed fixes")).toHaveCount(0, { timeout: 60_000 });
  return { toggle, panel };
}

test("previews one proposed fix, applies it on Accept, and undoes it in one step", async ({ page, baseURL }) => {
  // Scorelint proposes respelling measure 2's Db5 to stop the accidental churn.
  const { toggle, panel } = await openIssuesFor(page, baseURL, "mnx/upstream/examples/accidentals.mnx", 1);
  await panel.getByRole("button", { name: /m\.2\b/ }).click();
  await panel.getByRole("button", { name: "Preview fix" }).click();
  const review = page.getByRole("dialog");
  await expect(review.getByRole("heading", { name: "Preview fix: spelling/accidental-churn" })).toBeVisible();
  await expect(review.getByText(/^1 changed measure · Before .* · After /)).toBeVisible();

  await review.getByRole("button", { name: "Reject" }).click();
  await expect(review).toHaveCount(0);
  await expect(toggle).toHaveText("Issues (1)");

  await panel.getByRole("button", { name: "Preview fix" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Accept" }).click();
  // The respelled C#5 now follows Db5, which Scorelint reports under a different rule.
  await expect(panel.getByRole("button", { name: /spelling\/melodic-interval/ })).toBeVisible({ timeout: 30_000 });
  await expect(panel.getByRole("button", { name: /spelling\/accidental-churn/ })).toHaveCount(0);
  await page.locator('canvas[tabindex="0"]').focus();
  await page.keyboard.press("ControlOrMeta+Z");
  await expect(panel.getByRole("button", { name: /spelling\/accidental-churn/ })).toBeVisible({ timeout: 30_000 });
  await expect(toggle).toHaveText("Issues (1)");
});

test("Fix all applies every proposal for a rule as one undo step and refuses stale proposals", async ({
  page,
  baseURL,
}) => {
  // Fourteen beams cross a beat midpoint, and Scorelint proposes splitting each one.
  // The remaining finding (instrument/transposition) has no proposal.
  const { toggle, panel } = await openIssuesFor(page, baseURL, "mnx/fixtures/notation/orchestral-layout.mnx", 15);
  const fixAll = panel.getByRole("button", { name: "Fix all 14 rhythm/beam-boundary" });
  await fixAll.click();
  const review = page.getByRole("dialog");
  await expect(review.getByRole("heading", { name: "Fix all 14 rhythm/beam-boundary" })).toBeVisible();
  await expect(review).toContainText("Accepting applies them as one edit.");
  await review.getByRole("button", { name: "Accept" }).click();
  await expect(toggle).toHaveText("Issues (1)", { timeout: 30_000 });
  await expect(fixAll).toHaveCount(0);

  await page.locator('canvas[tabindex="0"]').focus();
  await page.keyboard.press("ControlOrMeta+Z");
  await expect(toggle).toHaveText("Issues (15)", { timeout: 30_000 });
  await expect(panel.getByText("Preparing proposed fixes")).toHaveCount(0, { timeout: 60_000 });

  // A change that lands while the review is open (here, a redo) makes the proposals stale.
  await fixAll.click();
  await expect(review.getByRole("button", { name: "Accept" })).toBeEnabled();
  await page.keyboard.press("ControlOrMeta+Shift+Z");
  await expect(
    review.getByRole("status").filter({ hasText: "The score changed after these fixes were proposed" }),
  ).toBeVisible();
  await expect(review.getByRole("button", { name: "Accept" })).toBeDisabled();
});
