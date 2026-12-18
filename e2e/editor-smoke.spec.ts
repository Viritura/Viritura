import { resolve } from "node:path";
import { expect, test, type Page, type Route } from "@playwright/test";

const TEST_API_PATTERNS = [
  "**/__test-api/auth/**",
  "http://api.*.localhost/auth/**",
  "http://api.viritura.localhost/auth/**",
  "https://api.viritura.com/auth/**",
];

async function mockGuestApi(page: Page): Promise<void> {
  const handleRoute = async (route: Route): Promise<void> => {
    const url = new URL(route.request().url());
    if (url.pathname.endsWith("/auth/me")) {
      await route.fulfill({ json: { authenticated: false, user: null } });
      return;
    }
    if (url.pathname.endsWith("/auth/capabilities")) {
      await route.fulfill({
        json: {
          gitHubLoginEnabled: false,
          googleLoginEnabled: false,
          emailRegistrationMode: "Disabled",
        },
      });
      return;
    }
    await route.fulfill({ status: 404, json: { error: "Unhandled test API request" } });
  };
  await Promise.all(TEST_API_PATTERNS.map((pattern) => page.route(pattern, handleRoute)));
}

async function openEditor(page: Page, path = "/"): Promise<void> {
  await page.addInitScript(() => {
    window.localStorage.setItem("viritura.startCenter.suppress", "1");
  });
  await mockGuestApi(page);
  await page.goto(path);
  await expect(page.locator('canvas[tabindex="0"]')).toBeVisible({ timeout: 45_000 });
  await expect(page.getByText("Laying out score")).toHaveCount(0, { timeout: 45_000 });
}

test("@smoke boots the editor and opens contextual help", async ({ page }) => {
  await openEditor(page);

  const canvas = page.locator('canvas[tabindex="0"]');
  const bounds = await canvas.boundingBox();
  expect(bounds?.width).toBeGreaterThan(0);
  expect(bounds?.height).toBeGreaterThan(0);

  await page.keyboard.press("F1");
  await expect(page.getByRole("dialog", { name: "Help Viritura", exact: true })).toBeVisible();
});

for (const width of [1100, 550]) {
  test(`aligns settings content across categories at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    await openEditor(page);
    await page.getByRole("button", { name: "Settings", exact: true }).click();
    const settings = page.getByRole("dialog", { name: "Settings" });
    await expect(settings.getByText("Editor", { exact: true })).toHaveCount(0);
    await expect(settings.getByRole("button", { name: "Close", exact: true })).toBeVisible();

    async function contentOffset(category: string, description: string, firstText: string) {
      await settings.getByRole("tab", { name: category, exact: true }).click();
      const panel = settings.getByRole("tabpanel");
      const title = await panel.getByRole("heading", { name: category, exact: true }).boundingBox();
      const subtitle = await panel.getByText(description, { exact: true }).boundingBox();
      const first = await panel.getByText(firstText, { exact: true }).boundingBox();
      if (!title || !subtitle || !first) throw new Error(`Missing layout bounds for ${category}`);
      return { x: first.x - title.x, y: first.y - (subtitle.y + subtitle.height) };
    }

    const appearance = await contentOffset("Appearance", "Editor chrome and colour theme.", "Theme");
    const chordTrack = await contentOffset(
      "Chord track",
      "Horizon track position, vertical stickiness, entry grid, and audition preferences.",
      "Sticky chord track",
    );
    const account = await contentOffset(
      "Account",
      "Identity, connected accounts, sign-in security, and account management.",
      "Sign in from the account button to manage your account.",
    );

    for (const offset of [appearance, chordTrack, account]) {
      expect(offset.x).toBeCloseTo(0);
      expect(offset.y).toBeCloseTo(appearance.y);
    }
  });
}

test("keeps the chord track at the top when scrolling a tall score with a bottom panel", async ({ page }) => {
  await page.setViewportSize({ width: 1100, height: 700 });
  await page.addInitScript(() => {
    Reflect.deleteProperty(window, "showOpenFilePicker");
    localStorage.setItem("viritura.workspace.docking", JSON.stringify({ panelSides: { "write-left": "bottom" } }));
  });
  await openEditor(page);

  const chooser = page.waitForEvent("filechooser");
  await page.keyboard.press("ControlOrMeta+Shift+O");
  await (await chooser).setFiles(resolve(import.meta.dirname, "..", "mnx", "scores", "orchestral-template.mnx"));
  await expect(page).toHaveTitle(/orchestral/i);
  const canvas = page.getByRole("application", { name: "Interactive music score" });
  await expect(canvas).toBeVisible({ timeout: 45_000 });
  const panel = page.locator("[data-workspace-panel='write-left']");
  await expect(panel).toBeVisible();
  await expect(panel).toHaveAttribute("data-side", "bottom");
  const track = page.getByRole("group", { name: "Concert-pitch chord track" });
  const trackLane = track.locator("[data-chord-lane]");
  await expect(trackLane).toBeVisible();
  const trackInset = () =>
    trackLane.evaluate((lane) => {
      const score = lane.closest("[aria-label='Concert-pitch chord track']");
      if (!score) throw new Error("Missing chord track");
      return lane.getBoundingClientRect().top - score.getBoundingClientRect().top;
    });

  // The natural lane is above the paper. If already pinned here, it can cover the first staff.
  await expect(trackLane).toHaveAttribute("data-pinned", "false");
  await expect.poll(trackInset).toBeLessThan(32);
  const captureScore = () => canvas.evaluate((element: HTMLCanvasElement) => element.toDataURL());
  const beforeScroll = await captureScore();
  await canvas.hover({ position: { x: 400, y: 180 } });
  await page.mouse.wheel(0, 900);
  await expect.poll(captureScore).not.toBe(beforeScroll);
  await expect(trackLane).toBeVisible();
  await expect(trackLane).toHaveAttribute("data-pinned", "true");
  await expect.poll(trackInset).toBeLessThan(32);

  await page.keyboard.down("Control");
  try {
    await page.mouse.wheel(0, 2000);
    await expect.poll(() => trackLane.evaluate((lane) => lane.getBoundingClientRect().height)).toBeCloseTo(37.5);
  } finally {
    await page.keyboard.up("Control");
  }
});

for (const fullscreenFocus of [true, false]) {
  test(`Click fullscreen ${fullscreenFocus ? "focuses on the score" : "keeps the workspace chrome"}`, async ({
    page,
  }) => {
    await page.addInitScript((focus) => {
      localStorage.setItem("viritura.workspace.docking", JSON.stringify({ fullscreenFocus: focus }));
    }, fullscreenFocus);
    await openEditor(page);
    await expect(page.getByRole("button", { name: "Enter fullscreen" })).toHaveCount(0);
    await page.getByRole("button", { name: "Click", exact: true }).click();
    const zone = page.locator("[data-workspace-status-zone]:visible");
    const statusChrome = zone.locator(":scope > *");
    const activity = page.getByRole("button", { name: "Publish", exact: true });
    const viewMode = zone.getByRole("button", { name: "View mode" });

    await expect(activity).toBeVisible();
    await viewMode.click();
    const responsive = page.getByRole("option", { name: "Responsive", exact: true });
    await expect(responsive.locator("svg.lucide-layout-template")).toBeVisible();
    await responsive.click();
    await expect(viewMode).toHaveText("Responsive");
    expect(await page.evaluate(() => Boolean(document.fullscreenElement))).toBe(false);

    await page.getByRole("button", { name: "Enter fullscreen" }).click();
    const exit = page.getByRole("button", { name: "Exit fullscreen" });
    await expect(exit).toBeAttached();
    if (fullscreenFocus) {
      await expect(activity).toBeHidden();
      await page.mouse.move(400, 300);
      await expect(statusChrome).toHaveCSS("opacity", "0");
      const viewport = page.viewportSize();
      if (!viewport) throw new Error("Missing editor viewport");
      await page.mouse.move(viewport.width / 2, viewport.height - 4);
    } else {
      await expect(activity).toBeVisible();
    }
    await expect(statusChrome).toHaveCSS("opacity", "1");
    await expect(viewMode).toHaveText("Responsive");
    await exit.click();
    await expect(page.getByRole("button", { name: "Enter fullscreen" })).toBeVisible();
    await expect(activity).toBeVisible();
    await expect(viewMode).toHaveText("Responsive");
  });
}

test("docks the status bar vertically and redocks a panel after closing its pop-out", async ({ page }) => {
  await openEditor(page);
  const workspace = page
    .locator("[data-workspace-shell]")
    .filter({ has: page.getByRole("button", { name: "Move status bar" }) });
  const statusZone = workspace.locator("[data-workspace-status-zone]");
  const grip = await statusZone.getByRole("button", { name: "Move status bar" }).boundingBox();
  const bounds = await workspace.boundingBox();
  if (!grip || !bounds) throw new Error("Missing status bar or workspace");

  await expect(statusZone).toHaveAttribute("data-side", "bottom");
  await page.mouse.move(grip.x + grip.width / 2, grip.y + grip.height / 2);
  await page.mouse.down();
  await page.mouse.move(bounds.x + bounds.width - 4, bounds.y + bounds.height / 2, { steps: 12 });
  await page.mouse.up();

  await expect(statusZone).toHaveAttribute("data-side", "right");

  const writeGrip = workspace.getByRole("button", { name: "Move Write panel" });
  await writeGrip.click({ button: "right" });
  await page.getByRole("button", { name: "Dock bottom" }).click();
  const panel = workspace.locator("[data-workspace-panel='write-left']");
  await expect(panel).toHaveAttribute("data-side", "bottom");
  await writeGrip.click({ button: "right" });
  const popupPromise = page.waitForEvent("popup");
  await page.getByRole("button", { name: "Open in separate window" }).click();
  const popup = await popupPromise;
  await expect(popup.getByRole("button", { name: "Return to editor" })).toBeVisible();
  await expect(writeGrip).toHaveCount(0);
  await popup.close();
  await expect(writeGrip).toBeVisible();
  await expect(panel).toHaveAttribute("data-side", "bottom");

  await page.reload();
  await expect(statusZone).toHaveAttribute("data-side", "right");
  await expect(panel).toHaveAttribute("data-side", "bottom");
});

test("drops a panel near the top of the highlighted bottom dock", async ({ page }) => {
  await openEditor(page);
  const workspace = page.locator("[data-workspace-shell]");
  const panel = workspace.locator("[data-workspace-panel='write-left']");
  const grip = await panel.getByRole("button", { name: "Move Write panel" }).boundingBox();
  const bounds = await workspace.boundingBox();
  if (!grip || !bounds) throw new Error("Missing panel drag handle or workspace");

  const x = grip.x + grip.width / 2;
  const guides = workspace.locator("[data-workspace-drop-preview]:not([data-insertion])");
  await expect(guides).toHaveCount(0);
  await page.mouse.move(x, grip.y + grip.height / 2);
  await page.mouse.down();
  await expect(guides).toHaveCount(0);
  await page.mouse.move(bounds.x + bounds.width / 2, bounds.y + bounds.height / 2, { steps: 12 });
  const highlight = guides.and(page.locator("[data-side='bottom']"));
  const rightGuide = guides.and(page.locator("[data-side='right']"));
  await expect(guides).toHaveCount(2);
  await expect(highlight).toHaveCSS("opacity", "0.35");
  await expect(rightGuide).toHaveCSS("opacity", "0.35");

  await page.mouse.move(bounds.x + bounds.width / 2, bounds.y + bounds.height - 40, { steps: 12 });
  await expect(highlight).toHaveCSS("opacity", "1");
  await expect(rightGuide).toHaveCSS("opacity", "0.35");
  const preview = await highlight.boundingBox();
  if (!preview) throw new Error("Missing bottom drop highlight");

  // Release inside the highlight, over the dragged panel's original side dock.
  await page.mouse.move(x, preview.y + 4, { steps: 12 });
  await expect(highlight).toHaveCSS("opacity", "1");
  await page.mouse.up();
  await expect(panel).toHaveAttribute("data-side", "bottom");
  await expect(guides).toHaveCount(0);
});

test("adapts the Write panel tabs, grip, and palettes to a bottom dock", async ({ page }) => {
  await page.setViewportSize({ width: 1100, height: 700 });
  await openEditor(page);
  const panel = page.locator("[data-workspace-panel='write-left']");
  const tabs = panel.getByRole("tablist");
  const grip = panel.getByRole("button", { name: "Move Write panel" });
  await expect(tabs).not.toHaveAttribute("aria-orientation", "vertical");
  await grip.click({ button: "right" });
  await page.getByRole("button", { name: "Dock bottom" }).click();
  await expect(tabs).toHaveAttribute("aria-orientation", "vertical");

  const palettes = tabs.getByRole("tab", { name: "Palettes" });
  const history = tabs.getByRole("tab", { name: "History" });
  await palettes.focus();
  await page.keyboard.press("ArrowDown");
  await expect(history).toBeFocused();
  await expect(history).toHaveAttribute("aria-selected", "true");
  await page.keyboard.press("ArrowUp");
  await expect(palettes).toHaveAttribute("aria-selected", "true");

  const section = panel.locator(".viritura-palette-row").first();
  await expect(section).toBeVisible();
  const tracks = () =>
    section.evaluate((row) => getComputedStyle(row.parentElement!).gridTemplateColumns.split(" ").length);
  await expect.poll(tracks).toBe(2);
  const [panelBox, tabsBox, tabContentBox, gripBox, mark] = await Promise.all([
    panel.boundingBox(),
    tabs.boundingBox(),
    panel.getByRole("tabpanel").boundingBox(),
    grip.boundingBox(),
    grip.locator("span").boundingBox(),
  ]);
  if (!panelBox || !tabsBox || !tabContentBox || !gripBox || !mark) throw new Error("Missing bottom panel chrome");
  expect(tabContentBox.x).toBeGreaterThan(tabsBox.x);
  expect(tabContentBox.y).toBe(tabsBox.y);
  expect(gripBox.width).toBeGreaterThan(panelBox.width - 4);
  expect(mark.width).toBeGreaterThan(mark.height);

  await page.setViewportSize({ width: 600, height: 700 });
  await expect.poll(tracks).toBe(1);
  await expect(tabs).toHaveAttribute("aria-orientation", "vertical");
});

test("keeps the bottom panel content visible after growing it", async ({ page }) => {
  await page.setViewportSize({ width: 1360, height: 768 });
  await page.addInitScript(() => {
    localStorage.setItem(
      "viritura.workspace.docking",
      JSON.stringify({ panelSides: { "write-left": "bottom" }, statusSide: "left" }),
    );
  });
  await openEditor(page);
  const panel = page.locator("[data-workspace-panel='write-left']");
  const resize = panel.locator("[data-panel-resize][data-side='top']");
  const surface = resize.locator("..");
  await expect(resize).toBeVisible();
  const edge = await resize.boundingBox();
  const before = await panel.boundingBox();
  if (!edge || !before) throw new Error("Missing bottom panel resize edge");
  const x = edge.x + edge.width / 2;
  const y = edge.y + edge.height / 2;

  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x, y - 80, { steps: 8 });
  await page.mouse.up();

  await expect(panel).toBeVisible();
  const after = await panel.boundingBox();
  expect(after?.height).toBe(before.height + 80);
  expect((await surface.boundingBox())?.height).toBe(after?.height);
  expect((await surface.boundingBox())?.y).toBe(after?.y);
});

test("keeps a bottom panel open unless a resize is released past the collapse threshold", async ({ page }) => {
  await page.setViewportSize({ width: 733, height: 500 });
  await page.addInitScript(() => {
    localStorage.setItem("viritura.workspace.docking", JSON.stringify({ panelSides: { "write-left": "bottom" } }));
  });
  await openEditor(page);
  const workspace = page.locator("[data-workspace-shell]");
  const panel = workspace.locator("[data-workspace-panel='write-left']");
  await expect(panel).toHaveAttribute("data-side", "bottom");
  const edge = await panel.locator("[data-panel-resize][data-side='top']").boundingBox();
  const start = await panel.boundingBox();
  if (!edge || !start) throw new Error("Missing bottom panel resize edge");
  const x = edge.x + edge.width / 2;
  const y = edge.y + edge.height / 2;

  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x, y + 80, { steps: 8 });
  await expect(panel.locator("[data-collapse-pending]")).toHaveCount(1);
  await page.mouse.move(x, y + 20, { steps: 8 });
  await expect(panel.locator("[data-collapse-pending]")).toHaveCount(0);
  await page.mouse.up();
  await expect(panel).toBeVisible();
  expect((await panel.boundingBox())?.height).toBeGreaterThan(100);

  const glass = await panel
    .locator(".vi-glass-panel")
    .first()
    .evaluate((element) => {
      const { backdropFilter, backgroundImage } = getComputedStyle(element);
      return { backdropFilter, backgroundImage };
    });
  expect(glass.backdropFilter).toMatch(/blur\(/);
  const resized = await panel.locator("[data-panel-resize][data-side='top']").boundingBox();
  if (!resized) throw new Error("Missing bottom panel resize edge");
  await page.mouse.move(x, resized.y + resized.height / 2);
  await page.mouse.down();
  await page.mouse.move(x, resized.y + 120, { steps: 8 });
  await page.mouse.up();
  await expect(panel).toHaveCount(0);
  const recovery = workspace.getByRole("button", { name: "Show panels" });
  await expect(recovery).toHaveCSS("backdrop-filter", glass.backdropFilter);
  await recovery.hover();
  await expect(recovery).toHaveCSS("background-image", glass.backgroundImage);
  await recovery.click();
  await expect(panel).toHaveAttribute("data-side", "bottom");
});

for (const side of ["left", "right"] as const) {
  test(`uses the compact status controls in the ${side} dock`, async ({ page }) => {
    await page.addInitScript((statusSide) => {
      localStorage.setItem("viritura.workspace.docking", JSON.stringify({ statusSide }));
    }, side);
    await openEditor(page);
    const zone = page.locator("[data-workspace-status-zone]");
    await expect(zone).toHaveAttribute("data-side", side);
    const bar = zone.getByRole("status");
    const rail = await bar.boundingBox();
    expect(rail?.width).toBeLessThanOrEqual(72);
    expect(rail?.height).toBeGreaterThan(rail?.width ?? Infinity);

    const pill = zone.locator("[data-workspace-status-content]");
    await expect(pill).not.toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
    const pillBox = await pill.boundingBox();
    const grip = await pill.getByRole("button", { name: "Move status bar" }).boundingBox();
    if (!pillBox || !grip) throw new Error("Missing status pill or drag handle");
    expect(grip.y).toBeGreaterThan(pillBox.y);
    expect(grip.x).toBeGreaterThanOrEqual(pillBox.x);
    expect(grip.x + grip.width).toBeLessThanOrEqual(pillBox.x + pillBox.width);
    expect(grip.y + grip.height).toBeLessThan(pillBox.y + pillBox.height);

    const slider = zone.getByRole("slider", { name: "Zoom slider" });
    await expect(slider).toHaveAttribute("aria-orientation", "vertical");
    const track = await slider.boundingBox();
    if (!track) throw new Error("Missing vertical zoom slider");
    expect(track.height).toBeGreaterThan(track.width);
    await slider.click({ position: { x: track.width / 2, y: track.height - 5 } });
    const lowZoom = Number(await slider.inputValue());
    await slider.click({ position: { x: track.width / 2, y: 5 } });
    await expect.poll(async () => Number(await slider.inputValue())).toBeGreaterThan(lowZoom);

    const zoomOptions = zone.getByRole("button", { name: "Zoom options" });
    await slider.press("End");
    const zoomLabel = zoomOptions.locator("span");
    await expect(zoomLabel).toHaveCSS("white-space", "nowrap");
    const zoomBox = await zoomOptions.boundingBox();
    const labelBox = await zoomLabel.boundingBox();
    const chevronBox = await zoomOptions.locator("svg").boundingBox();
    if (!zoomBox || !labelBox || !chevronBox) throw new Error("Missing zoom percentage or chevron");
    expect(labelBox.x).toBeGreaterThan(zoomBox.x);
    expect(labelBox.x + labelBox.width).toBeLessThan(zoomBox.x + zoomBox.width);
    expect(zoomBox.x + zoomBox.width).toBeLessThan(pillBox.x + pillBox.width);
    expect(chevronBox.y).toBeGreaterThanOrEqual(labelBox.y + labelBox.height);
    await zoomOptions.click();
    const zoomMenu = page.getByRole("menu", { name: "Zoom options" });
    await expect(zoomMenu).toHaveAttribute("data-side", side === "right" ? "left" : "right");
    await expect(zoomMenu.getByRole("menuitem", { name: "Reset to 100%" })).toBeVisible();
    const fitAction = zoomMenu.getByRole("menuitem", { name: "Fit view" });
    await expect(fitAction).toBeVisible();
    await fitAction.click();
    await zoomOptions.click();
    await zoomMenu.getByRole("menuitem", { name: "Reset to 100%" }).click();
    await expect(zoomOptions).toContainText("100%");

    const pitch = zone.getByRole("radiogroup", { name: "Pitch display" });
    await expect(pitch).toHaveAttribute("aria-orientation", "vertical");
    const concert = pitch.getByRole("radio", { name: "Concert", exact: true });
    const written = pitch.getByRole("radio", { name: "Written", exact: true });
    await expect(concert.getByText("Concert")).toHaveCSS("writing-mode", "sideways-lr");
    await expect(written.getByText("Written")).toHaveCSS("writing-mode", "sideways-lr");
    await concert.click();
    await expect(concert).toBeChecked();
    await concert.press("ArrowDown");
    await expect(written).toBeFocused();
    await expect(written).toBeChecked();

    const viewMode = zone.getByRole("button", { name: "View mode" });
    await expect(viewMode).toHaveText("");
    await expect(viewMode.locator("svg")).toHaveCount(1);
    await expect(viewMode).toHaveCSS("width", "28px");
    await expect(viewMode.locator("svg.lucide")).toBeVisible();
    await viewMode.click();
    const menu = page.getByRole("listbox", { name: "View mode" });
    await expect(menu).toHaveAttribute("data-side", side === "right" ? "left" : "right");
    for (const label of ["Page", "Spread", "Spread (H)", "Horizon", "Responsive"]) {
      const option = menu.getByRole("option", { name: label, exact: true });
      await expect(option.locator("svg:first-child[aria-hidden='true']")).toBeVisible();
    }
    const horizon = menu.getByRole("option", { name: "Horizon" });
    await expect(horizon.locator("svg.lucide-move-horizontal")).toBeVisible();
    await horizon.click();
    await expect(menu).toHaveCount(0);
    await expect(viewMode.locator("svg.lucide-move-horizontal")).toBeVisible();
    await viewMode.click();
    await expect(horizon).toHaveAttribute("aria-selected", "true");
    await page.keyboard.press("Escape");
    await expect(viewMode).toBeFocused();
    await viewMode.click();
    await page.locator('canvas[tabindex="0"]').click();
    await expect(menu).toHaveCount(0);
  });
}

test("keeps the right-hand Export panel and its menus live in a pop-out", async ({ page }) => {
  await openEditor(page);
  await page.getByRole("button", { name: "Publish", exact: true }).click();
  const panel = page.locator("[data-workspace-panel='publish-right']");
  await expect(panel).toHaveAttribute("data-side", "right");

  await panel.getByRole("button", { name: "Move Export panel" }).click({ button: "right" });
  const popupPromise = page.waitForEvent("popup");
  await page.getByRole("button", { name: "Open in separate window" }).click();
  const popup = await popupPromise;
  const format = popup.getByRole("combobox", { name: "Export format" });
  await format.click();
  await popup.getByRole("option", { name: "MIDI", exact: true }).click();
  await expect(format).toHaveText("MIDI");
  await popup.getByRole("button", { name: "Return to editor" }).click();

  await expect(panel.getByRole("combobox", { name: "Export format" })).toHaveText("MIDI");
  await panel.getByRole("button", { name: "Move Export panel" }).click({ button: "right" });
  await page.getByRole("button", { name: "Dock left" }).click();
  await expect(panel).toHaveAttribute("data-side", "left");
});

test("reorders panels and the status bar within shared docks", async ({ page }) => {
  await openEditor(page);
  await page.getByRole("button", { name: "Publish", exact: true }).click();
  const layouts = page.locator("[data-workspace-panel='publish-left']");
  const exportPanel = page.locator("[data-workspace-panel='publish-right']");
  const status = page.locator("[data-workspace-status-zone]");
  const layoutGrip = layouts.getByRole("button", { name: "Move Layouts panel" });
  const exportGrip = exportPanel.getByRole("button", { name: "Move Export panel" });
  const statusGrip = status.getByRole("button", { name: "Move status bar" });

  // Dock items glide into their new frames; measure only after they come to rest.
  const settle = () =>
    page.waitForFunction(() =>
      Array.from(document.querySelectorAll("[data-dock-item]")).every((item) => item.getAnimations().length === 0),
    );
  const dock = async (grip: typeof statusGrip, side: "right" | "bottom") => {
    await grip.click({ button: "right" });
    await page.getByRole("button", { name: `Dock ${side}` }).click();
    await settle();
  };
  const box = async (item: typeof status) => {
    const bounds = await item.boundingBox();
    if (!bounds) throw new Error(`Missing dock item: ${item}`);
    return bounds;
  };
  const drag = async (grip: typeof statusGrip, x: number, y: number, startX?: number) => {
    const start = await box(grip);
    await page.mouse.move(startX ?? start.x + start.width / 2, start.y + start.height / 2);
    await page.mouse.down();
    await page.mouse.move(x, y, { steps: 12 });
    await expect(page.locator("[data-insertion]")).toBeVisible();
    const lifted = page.locator("[data-dock-dragging]");
    await expect(lifted).toHaveCount(1);
    await expect(lifted).toHaveCSS("filter", "none");
    await expect(lifted).toHaveCSS("opacity", "1");
    if (await lifted.getAttribute("data-workspace-panel")) {
      await expect(lifted.locator(".vi-glass-panel").first()).toHaveCSS("backdrop-filter", /blur\(/);
    }
    const held = await box(lifted);
    expect(x).toBeGreaterThanOrEqual(held.x);
    expect(x).toBeLessThanOrEqual(held.x + held.width);
    await page.mouse.up();
    await expect(lifted).toHaveCount(0);
    await settle();
  };

  await dock(layoutGrip, "right");
  await dock(statusGrip, "right");
  const exportRight = await box(exportPanel);
  await drag(statusGrip, exportRight.x + exportRight.width / 4, exportRight.y + exportRight.height / 2);
  expect((await box(layouts)).x).toBeLessThan((await box(status)).x);
  expect((await box(status)).x).toBeLessThan((await box(exportPanel)).x);

  await dock(layoutGrip, "bottom");
  await dock(exportGrip, "bottom");
  await dock(statusGrip, "bottom");
  const layoutBottom = await box(layouts);
  const exportBottom = await box(exportPanel);
  await drag(
    exportGrip,
    layoutBottom.x + layoutBottom.width / 4,
    layoutBottom.y + layoutBottom.height / 2,
    exportBottom.x + 12,
  );
  expect((await box(exportPanel)).x).toBeLessThan((await box(layouts)).x);
  const row = await box(exportPanel);
  await drag(statusGrip, row.x + row.width / 2, row.y + row.height / 4);
  expect((await box(status)).y).toBeLessThan((await box(exportPanel)).y);

  await page.reload();
  const publish = page.getByRole("button", { name: "Publish", exact: true });
  if (!(await exportPanel.isVisible())) await publish.click();
  await expect(exportPanel).toHaveAttribute("data-side", "bottom");
  expect((await box(exportPanel)).x).toBeLessThan((await box(layouts)).x);
  expect((await box(status)).y).toBeLessThan((await box(exportPanel)).y);

  await statusGrip.click({ button: "right" });
  await page.getByRole("button", { name: "Move below panels" }).click();
  await settle();
  expect((await box(status)).y).toBeGreaterThan((await box(exportPanel)).y);
});

test("moves the activity bar between left, right, and bottom chrome", async ({ page }) => {
  await openEditor(page);
  const bar = page.locator(".app-chrome--side[data-side], .app-chrome--bottom[data-side]");
  const dragSurface = bar.getByRole("button", { name: "Move activity bar" });
  const checkGroups = async (horizontal: boolean) => {
    const [bounds, first, last, gap, settings] = await Promise.all([
      bar.boundingBox(),
      bar.getByRole("button", { name: "Setup", exact: true }).boundingBox(),
      bar.getByRole("button", { name: "Publish", exact: true }).boundingBox(),
      dragSurface.boundingBox(),
      bar.getByRole("button", { name: "Settings", exact: true }).boundingBox(),
    ]);
    if (!bounds || !first || !last || !gap || !settings) throw new Error("Missing activity bar controls");
    const axis = horizontal ? "x" : "y";
    const size = horizontal ? "width" : "height";
    expect(first[axis] - bounds[axis]).toBeLessThan(12);
    expect(bounds[axis] + bounds[size] - settings[axis] - settings[size]).toBeLessThan(16);
    expect(gap[axis]).toBeGreaterThanOrEqual(last[axis] + last[size]);
    expect(gap[axis] + gap[size]).toBeLessThanOrEqual(settings[axis]);
    expect(gap[size]).toBeGreaterThan(24);
  };
  await checkGroups(false);
  await dragSurface.hover();
  await expect(dragSurface).not.toHaveAttribute("title");
  const tooltip = page.getByRole("tooltip").filter({ hasText: "Drag to move activity bar" });
  await expect(tooltip).toBeVisible();
  const menu = page.getByRole("dialog", { name: "Move activity bar" });
  const leftGrip = await dragSurface.boundingBox();
  if (!leftGrip) throw new Error("Missing activity bar drag surface");
  const clickY = 8;
  await dragSurface.click({ button: "right", position: { x: leftGrip.width / 2, y: clickY } });
  await expect(menu).toBeVisible();
  await expect
    .poll(async () => Math.abs(((await menu.boundingBox())?.y ?? Infinity) - (leftGrip.y + clickY)))
    .toBeLessThan(12);
  await page.keyboard.press("Escape");
  await expect(menu).toHaveCount(0);
  await dragSurface.focus();
  await dragSurface.press("Enter");
  await expect(tooltip).toBeHidden();
  await expect(menu.getByRole("button", { name: "Dock left" })).toHaveAttribute("aria-pressed", "true");
  await menu.getByRole("button", { name: "Dock bottom" }).click();
  await expect(bar).toHaveAttribute("data-side", "bottom");
  await expect(bar).toHaveCSS("flex-direction", "row");
  await checkGroups(true);

  const start = await dragSurface.boundingBox();
  if (!start) throw new Error("Missing activity bar drag surface");
  await page.mouse.move(start.x + start.width / 2, start.y + start.height / 2);
  await page.mouse.down();
  const row = await page.locator("[data-app-row]").boundingBox();
  if (!row) throw new Error("Missing app chrome region");
  await page.mouse.move(row.x + row.width - 8, row.y + row.height / 2, { steps: 12 });
  await expect(page.locator("[data-app-row]")).toHaveAttribute("data-dock-target", "right");
  await page.mouse.up();
  await expect(bar).toHaveAttribute("data-side", "right");
  await expect(bar).toHaveCSS("flex-direction", "column");
  await checkGroups(false);
  await expect(menu).toHaveCount(0);
  await dragSurface.click({ button: "right" });
  await expect(menu.getByRole("button", { name: "Dock right" })).toHaveAttribute("aria-pressed", "true");
  await page.keyboard.press("Escape");
  await expect(menu).toHaveCount(0);

  await page.reload();
  await expect(page.locator(".app-chrome--side[data-side='right']")).toBeVisible();
});

test("unpins, reorders, and re-pins activity bar items", async ({ page }) => {
  await openEditor(page);
  const bar = page.locator(".app-chrome--side[data-side], .app-chrome--bottom[data-side]");
  const item = (name: string) => bar.getByRole("button", { name, exact: true });
  const activityNames = () =>
    bar
      .locator("[data-activity-status-slot]")
      .evaluate((slot) =>
        [...(slot.parentElement?.querySelectorAll<HTMLButtonElement>("button[aria-label]") ?? [])]
          .filter(
            (button) =>
              !slot.contains(button) && !button.closest("[class*='bottomActions']") && button.ariaHasPopup !== "dialog",
          )
          .map((button) => button.getAttribute("aria-label")),
      );

  await item("Picture").click({ button: "right" });
  const itemMenu = page.getByRole("menu");
  await expect(itemMenu.getByRole("menuitem")).toHaveText(["Unpin from activity bar", "Customize activity bar"]);
  await itemMenu.getByRole("menuitem", { name: "Unpin from activity bar" }).click();
  await expect(item("Picture")).toHaveCount(0);

  const roll = await item("Roll").boundingBox();
  const setup = await item("Setup").boundingBox();
  if (!roll || !setup) throw new Error("Missing activity buttons");
  await page.mouse.move(roll.x + roll.width / 2, roll.y + roll.height / 2);
  await page.mouse.down();
  await page.mouse.move(setup.x + setup.width / 2, setup.y + 2, { steps: 12 });
  await page.mouse.up();
  await expect.poll(activityNames).toEqual(["Roll", "Setup", "Write", "Engrave", "Play", "Click", "Review", "Publish"]);

  await page.reload();
  await expect(item("Picture")).toHaveCount(0);
  await item("Setup").click({ button: "right" });
  await page.getByRole("menuitem", { name: "Customize activity bar" }).click();
  const settings = page.getByRole("dialog", { name: "Settings" });
  const settingsOrder = ["Roll", "Setup", "Write", "Engrave", "Play", "Click", "Review", "Publish", "Picture"];
  const activityGroup = settings.getByRole("group", { name: "Activities", exact: true });
  for (const [index, name] of settingsOrder.entries()) {
    await expect(activityGroup.getByRole("checkbox").nth(index)).toHaveAccessibleName(name);
  }
  await expect(settings.getByRole("button", { name: "Reorder Picture" })).toHaveCount(0);

  const setupGrip = await settings.getByRole("button", { name: "Reorder Setup" }).boundingBox();
  const rollGrip = await settings.getByRole("button", { name: "Reorder Roll" }).boundingBox();
  if (!setupGrip || !rollGrip) throw new Error("Missing settings reorder handles");
  await page.mouse.move(setupGrip.x + setupGrip.width / 2, setupGrip.y + setupGrip.height / 2);
  await page.mouse.down();
  await page.mouse.move(rollGrip.x + rollGrip.width / 2, rollGrip.y + rollGrip.height / 2, { steps: 12 });
  await page.mouse.up();
  await expect(activityGroup.getByRole("checkbox").first()).toHaveAccessibleName("Setup");

  await page.keyboard.press("Escape");
  await expect(settings).toHaveCount(0);

  const more = item("More activities");
  const overflow = page.getByRole("dialog", { name: "More activities" });
  await more.press("Enter");
  const openPicture = overflow.getByRole("button", { name: "Picture", exact: true });
  await expect(openPicture.locator("svg.lucide-clapperboard")).toBeVisible();
  await openPicture.click();
  await expect(item("Picture")).toHaveAttribute("aria-pressed", "true");
  await item("Write").click();
  await expect(item("Picture")).toHaveCount(0);

  await more.press("Enter");
  await expect(openPicture).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(overflow.getByRole("button", { name: "Pin Picture to activity bar" })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(more).toHaveCount(0);
  await expect(item("Picture")).toBeVisible();
  await expect(item("Write")).toHaveAttribute("aria-pressed", "true");
  await expect
    .poll(activityNames)
    .toEqual(["Setup", "Roll", "Write", "Engrave", "Play", "Click", "Picture", "Review", "Publish"]);
});

test("reorders activity bar items with the keyboard without taking over button activation", async ({ page }) => {
  await openEditor(page);
  const bar = page.locator(".app-chrome--side[data-side], .app-chrome--bottom[data-side]");
  await bar.getByRole("button", { name: "Move activity bar" }).press("Enter");
  await page.getByRole("button", { name: "Dock bottom" }).click();
  await expect(bar).toHaveAttribute("data-side", "bottom");
  const write = bar.getByRole("button", { name: "Write", exact: true });
  const setup = bar.getByRole("button", { name: "Setup", exact: true });
  const dragStatus = bar.getByRole("status");
  const order = () =>
    bar
      .getByRole("button", { name: /^(Setup|Write)$/ })
      .evaluateAll((buttons) => buttons.map((button) => button.getAttribute("aria-label")));

  await write.press("Shift+Space");
  await expect(dragStatus).toContainText("moved over droppable area write");
  await page.keyboard.press("ArrowLeft");
  await expect(dragStatus).toContainText("moved over droppable area setup");
  await page.keyboard.press("Escape");
  await expect.poll(order).toEqual(["Setup", "Write"]);

  await write.press("Shift+Space");
  await expect(dragStatus).toContainText("moved over droppable area write");
  await page.keyboard.press("ArrowLeft");
  await expect(dragStatus).toContainText("moved over droppable area setup");
  await page.keyboard.press("Space");
  await expect.poll(order).toEqual(["Write", "Setup"]);
  await expect(write).toBeFocused();
  await expect(write).toHaveAttribute("aria-pressed", "true");

  await setup.press("Space");
  await expect(setup).toHaveAttribute("aria-pressed", "true");
  await write.press("Enter");
  await expect(write).toHaveAttribute("aria-pressed", "true");
});

test("hosts the status bar in the activity bar gap", async ({ page }) => {
  await openEditor(page);
  const slot = page.locator("[data-activity-status-slot]");
  const status = page.locator("[data-workspace-status-zone]");
  const grip = status.getByRole("button", { name: "Move status bar" });
  const start = await grip.boundingBox();
  const target = await slot.boundingBox();
  if (!start || !target) throw new Error("Missing status grip or activity bar gap");
  await page.mouse.move(start.x + start.width / 2, start.y + start.height / 2);
  await page.mouse.down();
  await page.mouse.move(target.x + target.width / 2, target.y + target.height / 2, { steps: 12 });
  await expect(slot).toHaveAttribute("data-bar-drop", "active");
  await page.mouse.up();
  await expect(slot.locator("[data-workspace-status-zone][data-side='left']")).toBeVisible();
  await expect(status).toHaveCount(1);
  await expect(slot).not.toHaveAttribute("data-bar-drop");

  const fits = await slot.evaluate((element) => {
    const content = element.querySelector("[data-workspace-status-content]");
    return content !== null && content.getBoundingClientRect().width <= element.getBoundingClientRect().width;
  });
  expect(fits).toBe(true);

  const activityBar = page.locator(".app-chrome--side[data-side]");
  // Play has no status bar; the hidden Write workspace must not keep its bar in the shared gap.
  await activityBar.getByRole("button", { name: "Play", exact: true }).click();
  await expect(slot.locator("[data-workspace-status-zone]")).toHaveCount(0);
  await activityBar.getByRole("button", { name: "Write", exact: true }).click();
  await expect(slot.locator("[data-workspace-status-zone]")).toHaveCount(1);

  await page.reload();
  await expect(slot.locator("[data-workspace-status-zone]")).toBeVisible({ timeout: 45_000 });
  await slot.getByRole("button", { name: "Move status bar" }).press("Enter");
  const menu = page.getByRole("dialog", { name: "Move status bar" });
  await expect(menu.getByRole("button", { name: "Dock in activity bar" })).toHaveAttribute("aria-pressed", "true");
  await menu.getByRole("button", { name: "Dock bottom" }).click();
  await expect(slot.locator("[data-workspace-status-zone]")).toHaveCount(0);
  await expect(page.locator("[data-workspace-status-zone][data-side='bottom']")).toBeVisible();
});

test("swaps the top bar and shares edge docks with the transport", async ({ page }) => {
  await page.setViewportSize({ width: 1400, height: 1250 });
  await openEditor(page);
  const nav = page.locator("[data-navbar-bar-slot]");
  const status = page.locator("[data-workspace-status-zone]:visible");
  const transport = page.locator("[data-workspace-transport-zone]:visible");
  const menu = async (label: string, dock: string) => {
    await page.getByRole("button", { name: label }).press("Enter");
    await page.getByRole("dialog", { name: label }).getByRole("button", { name: dock, exact: true }).click();
  };
  await expect(nav.getByRole("button", { name: "Play", exact: true })).toBeVisible();
  const grip = await status.getByRole("button", { name: "Move status bar" }).boundingBox();
  const destination = await nav.boundingBox();
  if (!grip || !destination) throw new Error("Missing status grip or top navigation drop region");
  await page.mouse.move(grip.x + grip.width / 2, grip.y + grip.height / 2);
  await page.mouse.down();
  await page.mouse.move(destination.x + destination.width / 2, destination.y + destination.height / 2, { steps: 12 });
  await expect(nav).toHaveAttribute("data-bar-drop", "active");
  await expect(status).toHaveAttribute("data-dock-dragging", "");
  await page.mouse.up();
  await expect(nav.locator("[data-dock-item]")).toHaveCount(1);
  await expect(nav.locator("[data-workspace-status-zone]")).toBeVisible();
  await expect(transport).toHaveAttribute("data-side", "bottom");

  await menu("Move status bar", "Dock bottom");
  await expect(page.locator("[data-workspace-bar-rail][data-side=bottom] > [data-dock-item]")).toHaveCount(2);
  await expect
    .poll(async () => {
      const [a, b] = await Promise.all(
        [status, transport].map((bar) => bar.locator("[data-workspace-bar-content]").boundingBox()),
      );
      return Boolean(
        a &&
        b &&
        (a.x + a.width <= b.x || b.x + b.width <= a.x) &&
        Math.abs(a.y - b.y) < 1 &&
        Math.abs(a.height - b.height) < 1,
      );
    })
    .toBe(true);

  await menu("Move transport controls", "Dock in activity bar");
  await menu("Move status bar", "Dock in activity bar");
  const activitySlot = page.locator("[data-activity-status-slot]");
  await expect(activitySlot.locator("[data-dock-item]")).toHaveCount(2);
  const play = activitySlot.getByRole("button", { name: "Play", exact: true });
  const stop = activitySlot.getByRole("button", { name: "Stop", exact: true });
  await expect
    .poll(async () => {
      const [a, b, slot] = await Promise.all([play.boundingBox(), stop.boundingBox(), activitySlot.boundingBox()]);
      return Boolean(a && b && slot && Math.abs(a.x - b.x) < 1 && a.y + a.height <= b.y && a.width <= slot.width);
    })
    .toBe(true);

  await page.reload();
  await expect(activitySlot.locator("[data-dock-item]")).toHaveCount(2);
});

test("spaces the transport grip like the controls on both dock axes", async ({ page }) => {
  await openEditor(page);
  const bar = page.locator("[data-workspace-transport-zone]:visible");
  for (const [side, gap] of [
    ["bottom", 8],
    ["right", 10],
  ] as const) {
    await bar.getByRole("button", { name: "Move transport controls" }).press("Enter");
    const menu = page.getByRole("dialog", { name: "Move transport controls" });
    await menu.getByRole("button", { name: `Dock ${side}` }).click();
    await expect(bar).toHaveAttribute("data-side", side);
    await expect
      .poll(() =>
        bar.evaluate((element, horizontal) => {
          const grab = element.querySelector('button[aria-label="Move transport controls"]');
          const pill = grab?.firstElementChild;
          const first = element.querySelector('button[aria-label="Back to start"]');
          const second = element.querySelector('button[aria-label="Play"]');
          if (!grab || !pill || !first || !second) throw new Error("Missing grip or playback control");
          const [hit, grip, back, play] = [grab, pill, first, second].map((node) => node.getBoundingClientRect());
          const start = horizontal ? "left" : "top";
          const end = horizontal ? "right" : "bottom";
          return [grip[start] - hit[start], hit[end] - grip[end], back[start] - grip[end], play[start] - back[end]].map(
            Math.round,
          );
        }, side === "bottom"),
      )
      .toEqual([gap, gap, gap, gap]);
  }
});

test("matches the active theme for the status bar and transport", async ({ page }) => {
  await openEditor(page);
  const surfaces = page.locator("[data-workspace-bar-content]:visible");
  await expect(surfaces).toHaveCount(2);
  const palette = () =>
    surfaces.evaluateAll((elements) =>
      elements.map((element) => {
        const { backgroundColor, color } = getComputedStyle(element);
        return { backgroundColor, color };
      }),
    );
  await page.evaluate(() => document.documentElement.setAttribute("data-theme", "light"));
  const light = await palette();
  await page.evaluate(() => document.documentElement.setAttribute("data-theme", "dark"));
  const dark = await palette();
  expect(light[0]).toEqual(light[1]);
  expect(dark[0]).toEqual(dark[1]);
  expect(light[0]?.backgroundColor).not.toEqual(dark[0]?.backgroundColor);
  expect(light[0]?.color).not.toEqual(dark[0]?.color);
  await page.evaluate(() => document.documentElement.setAttribute("data-theme", "midnight"));
  expect(await palette()).toEqual(dark);
});

test("keeps frame stepping and timecode entry in the vertical Picture transport", async ({ page }) => {
  await openEditor(page);
  const activitySlot = page.locator(".app-chrome--side, .app-chrome--bottom");
  await activitySlot.getByRole("button", { name: "Picture", exact: true }).click();
  const transport = page.getByRole("toolbar", { name: "Picture transport" });
  await page.getByRole("button", { name: "Move transport controls" }).press("Enter");
  await page
    .getByRole("dialog", { name: "Move transport controls" })
    .getByRole("button", { name: "Dock right" })
    .click();
  const timecode = transport.getByRole("button", { name: "Go to timecode" });
  await expect(timecode).toHaveCSS("writing-mode", "vertical-rl");
  await transport.getByRole("button", { name: "Forward one frame" }).click();
  await timecode.click();
  const jump = page.getByRole("dialog", { name: "Jump to timecode" });
  await jump.getByRole("textbox", { name: "Jump to timecode" }).fill("00:00:01:00");
  await jump.getByRole("textbox").press("Enter");
  await expect(jump).toHaveCount(0);
  await expect(timecode).toHaveText("00:00:01:00");
});

for (const orientation of ["horizontal", "vertical"] as const) {
  test(`adapts the pitch toggle to available ${orientation} status space`, async ({ page }) => {
    await page.setViewportSize({ width: 1400, height: 1300 });
    await openEditor(page);
    const status = page.locator("[data-workspace-status-zone]");
    await status.getByRole("button", { name: "Move status bar" }).press("Enter");
    await page.getByRole("button", { name: "Dock in activity bar" }).click();
    const slot = page.locator("[data-activity-status-slot]");
    const expanded = slot.getByRole("radiogroup", { name: "Pitch display" });
    const compact = slot.getByRole("button", { name: /^Pitch display:/ });
    await expect(expanded).toBeVisible();
    await expect(slot.getByRole("button", { name: /fullscreen/ })).toHaveCount(0);
    if (orientation === "horizontal") {
      await page.getByRole("button", { name: "Move activity bar" }).press("Enter");
      await page
        .getByRole("dialog", { name: "Move activity bar" })
        .getByRole("button", { name: "Dock bottom" })
        .click();
    }

    const checkFit = async () => {
      await expect
        .poll(() =>
          slot.evaluate((element) => {
            const content = element.querySelector<HTMLElement>("[data-workspace-status-content]");
            if (!content) return false;
            const style = getComputedStyle(element);
            const width = element.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
            const height = element.clientHeight - parseFloat(style.paddingTop) - parseFloat(style.paddingBottom);
            return content.scrollWidth <= width + 1 && content.scrollHeight <= height + 1;
          }),
        )
        .toBe(true);
    };
    await page.setViewportSize({ width: orientation === "horizontal" ? 1000 : 1400, height: 900 });
    await expect(compact).toBeVisible();
    await expect(expanded).toHaveCount(0);
    await checkFit();
    const before = await compact.textContent();
    await compact.click();
    await expect(compact).toHaveText(before === "Written" ? "Concert" : "Written");
    await page.setViewportSize({ width: 1400, height: 1300 });
    await expect(expanded).toBeVisible();
    await expect(expanded.getByRole("radio", { name: before === "Written" ? "Concert" : "Written" })).toHaveAttribute(
      "aria-checked",
      "true",
    );

    await checkFit();
  });
}

test("auditions direct, early-reflection, and full-hall room demo audio", async ({ page }) => {
  await page.addInitScript(() => {
    const start = AudioBufferSourceNode.prototype.start;
    AudioBufferSourceNode.prototype.start = function (...args: Parameters<typeof start>) {
      start.apply(this, args);
      const dialog = document.querySelector('[role="dialog"]');
      if (!dialog?.textContent?.includes("Room acoustics demo") || this.buffer?.numberOfChannels !== 2) return;
      const energy = (channel: number) =>
        this.buffer!.getChannelData(channel).reduce((sum, sample) => sum + sample * sample, 0);
      dialog.setAttribute("data-audition-energy", JSON.stringify([energy(0), energy(1)]));
      const tail = this.buffer.getChannelData(1).subarray(Math.ceil(2 * this.buffer.sampleRate));
      dialog.setAttribute("data-audition-tail", String(tail.reduce((sum, sample) => sum + sample * sample, 0)));
    };
  });
  await openEditor(page);
  await page.locator(".app-chrome--side").getByRole("button", { name: "Play", exact: true }).click();
  await page.getByRole("button", { name: "Room demo", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Room acoustics demo" });
  const energy = async (): Promise<number[]> => JSON.parse((await dialog.getAttribute("data-audition-energy")) ?? "[]");

  await dialog.getByRole("button", { name: "Direct only" }).click();
  await expect.poll(async () => (await energy())[0]).toBeGreaterThan(0);
  expect((await energy())[1]).toBe(0);
  const directEnergy = await energy();
  await dialog.getByRole("button", { name: "Walls and ceiling" }).click();
  await expect.poll(async () => (await energy())[1]).toBeGreaterThan(0);

  await dialog.getByRole("slider", { name: "Room width", exact: true }).fill("24");
  await dialog.getByRole("slider", { name: "Room depth", exact: true }).fill("32");
  await dialog.getByRole("slider", { name: "Room height", exact: true }).fill("8");
  await expect(dialog.getByRole("img", { name: /24 by 32 by 8 meter room/ })).toBeVisible();
  await expect(dialog.getByRole("slider", { name: "Source left/right", exact: true })).toHaveValue("8");
  await expect(dialog.getByRole("slider", { name: "Listener left/right", exact: true })).toHaveValue("12");
  for (const label of ["Source", "Listener"]) {
    await expect(dialog.getByRole("slider", { name: `${label} depth`, exact: true })).toHaveValue("11");
    await expect(dialog.getByRole("slider", { name: `${label} height`, exact: true })).toHaveValue("1.2");
  }
  await dialog.getByRole("button", { name: "Direct only" }).click();
  await expect.poll(energy).toEqual(directEnergy);
  const previousEnergy = await energy();
  await dialog.getByRole("button", { name: "Walls and ceiling" }).click();
  await expect.poll(energy).not.toEqual(previousEnergy);
  await expect(dialog).toHaveAttribute("data-audition-tail", "0");

  await dialog.getByRole("button", { name: "Full hall" }).click();
  await expect.poll(async () => Number(await dialog.getAttribute("data-audition-tail"))).toBeGreaterThan(1e-10);

  await dialog.getByRole("slider", { name: /Source left\/right/ }).fill("14");
  await dialog.getByRole("button", { name: "Direct only" }).click();
  await expect.poll(async () => (await energy())[0]).toBeLessThan(1e-10);
  expect((await energy())[1]).toBeGreaterThan(0);

  await dialog.getByRole("slider", { name: "Room width", exact: true }).fill("4");
  await dialog.getByRole("slider", { name: "Room depth", exact: true }).fill("4");
  await dialog.getByRole("slider", { name: "Room height", exact: true }).fill("3");
  await expect(dialog.getByRole("slider", { name: "Source left/right", exact: true })).toHaveValue("3.5");
  await expect(dialog.getByRole("slider", { name: "Listener left/right", exact: true })).toHaveValue("2");
  for (const label of ["Source", "Listener"]) {
    await expect(dialog.getByRole("slider", { name: `${label} depth`, exact: true })).toHaveValue("0.5");
    await expect(dialog.getByRole("slider", { name: `${label} height`, exact: true })).toHaveValue("1.2");
  }
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
});

test("@smoke edits and undoes the current document", async ({ page }) => {
  await openEditor(page);

  await page.getByRole("button", { name: "Setup" }).click();
  await page.getByRole("tab", { name: "Project" }).click();
  const title = page.getByRole("textbox", { name: "Title", exact: true });
  await title.fill("Playwright Edit");
  await title.press("Enter");
  await expect(title).toHaveValue("Playwright Edit");
  await expect(page).toHaveTitle(/ • — Viritura/);

  await page.getByRole("menuitem", { name: "Edit" }).click();
  const undo = page.getByRole("menuitem", { name: /^Undo/ });
  await expect(undo).toBeEnabled();
  await undo.click();
  await page.getByRole("button", { name: "Write" }).click();
  await page.getByRole("button", { name: "Setup" }).click();
  await page.getByRole("tab", { name: "Project" }).click();
  await expect(page.getByRole("textbox", { name: "Title", exact: true })).toHaveValue("Symphony No. 5 - Opus 67");
});

test("keeps palette search and tiles aligned while scrolling and filtering", async ({ page }) => {
  await openEditor(page);
  const search = page.getByRole("textbox", { name: "Search palettes" });
  const treble = page.getByRole("button", { name: "Treble", exact: true });
  await expect(treble).toBeVisible();

  const alignment = (tileName: string) =>
    search.evaluate((input, name) => {
      const header = input.parentElement?.parentElement;
      const scroll = header?.nextElementSibling;
      const tile = scroll?.querySelector<HTMLButtonElement>(`button[aria-label="${name}"]`);
      const grid = tile?.parentElement;
      const toggle = header?.querySelector<HTMLButtonElement>(":scope > button");
      if (!(scroll instanceof HTMLElement) || !grid || !toggle) throw new Error("Palette controls are missing");

      const tiles = Array.from(grid.children);
      const first = tiles[0]?.getBoundingClientRect();
      if (!first) throw new Error("Palette grid is empty");
      const firstRow = tiles.filter((item) => Math.abs(item.getBoundingClientRect().top - first.top) < 1);
      const last = firstRow[firstRow.length - 1].getBoundingClientRect();
      const gridBounds = grid.getBoundingClientRect();
      const scrollBounds = scroll.getBoundingClientRect();
      return {
        leftError: Math.abs(input.getBoundingClientRect().left - first.left),
        rightError: Math.abs(toggle.getBoundingClientRect().right - gridBounds.right),
        lastTileError: Math.abs(toggle.getBoundingClientRect().right - last.right),
        insetError: Math.abs(gridBounds.left - scrollBounds.left - (scrollBounds.right - gridBounds.right)),
        overflow: scroll.scrollHeight > scroll.clientHeight,
      };
    }, tileName);

  const assertAligned = (result: Awaited<ReturnType<typeof alignment>>) => {
    expect(result.leftError).toBeLessThan(1);
    expect(result.rightError).toBeLessThan(1);
    expect(result.insetError).toBeLessThan(1);
  };

  const idle = await alignment("Treble");
  expect(idle.overflow).toBe(true);
  assertAligned(idle);
  expect(idle.lastTileError).toBeLessThan(1);

  await page.locator(".viritura-scroll").filter({ has: treble }).hover();
  const hovered = await alignment("Treble");
  assertAligned(hovered);
  expect(hovered.lastTileError).toBeLessThan(1);

  await search.fill("down-bow");
  await expect(page.getByRole("button", { name: "Down-bow", exact: true })).toBeVisible();
  const filtered = await alignment("Down-bow");
  expect(filtered.overflow).toBe(false);
  assertAligned(filtered);
});

test("keeps Engrave accordion content on one horizontal grid", async ({ page }) => {
  await openEditor(page);
  await page.getByRole("button", { name: "Engrave", exact: true }).click();

  const layoutPanel = page.getByTestId("layout-style-panel");
  const profile = layoutPanel.getByRole("combobox", { name: "Layout profile" });
  await expect(profile).toBeVisible();
  await expect(layoutPanel.getByRole("combobox", { name: "Layout type" })).toHaveCount(0);
  await profile.click();
  await expect(page.getByRole("option", { name: "Score", exact: true })).toBeVisible();
  await expect(page.getByRole("option", { name: "Part", exact: true })).toBeVisible();
  await page.keyboard.press("Escape");

  const assertSectionInset = async (panelId: string, name: string) => {
    const trigger = page.getByTestId(panelId).getByRole("button", { name, exact: true });
    if ((await trigger.getAttribute("aria-expanded")) === "false") await trigger.click();
    await expect(trigger).toHaveAttribute("aria-expanded", "true");
    const metrics = await trigger.evaluate((button) => {
      const contentId = button.getAttribute("aria-controls");
      const content = contentId ? document.getElementById(contentId) : null;
      const inner = content?.firstElementChild;
      const first = inner?.firstElementChild;
      if (!inner || !first) throw new Error("Engrave section content is missing");
      const bounds = inner.getBoundingClientRect();
      const child = first.getBoundingClientRect();
      const pageSize = first.querySelector('[role="combobox"][aria-label="Page size"]');
      const fieldLabel = first.querySelector('[id^="style-"]');
      return {
        left: child.left - bounds.left,
        right: bounds.right - child.right,
        fieldLeft: fieldLabel ? fieldLabel.getBoundingClientRect().left - bounds.left : null,
        controlLeft: pageSize ? pageSize.getBoundingClientRect().left - bounds.left : null,
        controlRight: pageSize ? bounds.right - pageSize.getBoundingClientRect().right : null,
      };
    });
    expect(metrics.left).toBeCloseTo(12, 0);
    expect(metrics.right).toBeCloseTo(12, 0);
    if (metrics.fieldLeft !== null) expect(metrics.fieldLeft).toBeCloseTo(12, 0);
    if (metrics.controlLeft !== null) expect(metrics.controlLeft).toBeCloseTo(12, 0);
    if (metrics.controlRight !== null) expect(metrics.controlRight).toBeCloseTo(12, 0);
  };

  for (const name of ["Bar numbers", "Page layout", "Page turns", "Systems and breaks"]) {
    await expect(page.getByTestId("layout-style-panel").getByRole("button", { name, exact: true })).toHaveAttribute(
      "aria-expanded",
      "false",
    );
    await assertSectionInset("layout-style-panel", name);
  }

  const systems = page.getByTestId("layout-style-panel");
  const headingInsets = await systems.evaluate((panel) => {
    const trigger = Array.from(panel.querySelectorAll<HTMLButtonElement>("button[aria-controls]")).find(
      (button) => button.textContent?.trim() === "Systems and breaks",
    );
    const contentId = trigger?.getAttribute("aria-controls");
    const content = contentId ? document.getElementById(contentId) : null;
    if (!content) throw new Error("Systems section is missing");
    const names = ["Forced breaks", "Instrument Labels", "Auto-hide empty staves"];
    return names.map((name) => {
      const heading = Array.from(content.querySelectorAll("span,div")).find(
        (element) => element.children.length === 0 && element.textContent?.trim() === name,
      );
      if (!heading) throw new Error(`Systems heading is missing: ${name}`);
      return heading.getBoundingClientRect().left - content.getBoundingClientRect().left;
    });
  });
  for (const inset of headingInsets) expect(inset).toBeCloseTo(12, 0);

  await page.getByRole("tab", { name: "House style", exact: true }).click();
  const scoreSwitcherHint = page.getByRole("button", { name: "Got it" });
  if (await scoreSwitcherHint.isVisible()) await scoreSwitcherHint.click();
  await expect(page.getByRole("button", { name: "More house style actions", exact: true })).toHaveCount(0);
  for (const name of [
    "Bar Numbers",
    "Chord Symbols",
    "Instrument Changes",
    "Page Layout",
    "Page Turns",
    "Text Styles",
    "Time Signatures",
  ]) {
    await expect(page.getByTestId("house-style-panel").getByRole("button", { name, exact: true })).toHaveAttribute(
      "aria-expanded",
      "false",
    );
    await assertSectionInset("house-style-panel", name);
  }

  await page.getByRole("tab", { name: "Layout", exact: true }).click();
  await assertSectionInset("layout-style-panel", "Page layout");
  const pageSize = page.getByTestId("layout-style-panel").getByRole("combobox", { name: "Page size", exact: true });
  await pageSize.click();
  await page.getByRole("option", { name: "Letter", exact: true }).click();
  await assertSectionInset("layout-style-panel", "Page layout");
  const customField = layoutPanel
    .locator('[data-custom="true"]')
    .filter({ has: page.getByRole("combobox", { name: "Page size", exact: true }) });
  await expect(customField).toHaveCount(1);
  const decoration = await customField.evaluate((field) => {
    const style = getComputedStyle(field);
    return { shadow: style.boxShadow, leftBorder: style.borderLeftWidth };
  });
  expect(decoration.shadow).toBe("none");
  expect(decoration.leftBorder).toBe("0px");
  await expect(layoutPanel.getByRole("list", { name: "Page size sources" })).toBeVisible();

  const fieldActions = layoutPanel.getByRole("button", { name: "Page size actions", exact: true });
  await expect(fieldActions).toHaveText("");
  await expect(fieldActions.locator("svg")).toHaveClass(/lucide-ellipsis/);
  const buttonBounds = await fieldActions.boundingBox();
  if (!buttonBounds) throw new Error("Page size action button is missing");
  expect(buttonBounds.width).toBeCloseTo(buttonBounds.height, 0);
  await fieldActions.focus();
  await page.keyboard.press("ArrowDown");
  await expect(page.getByRole("menuitem", { name: "Reset to A4 portrait", exact: true })).toBeVisible();
  await expect(page.getByRole("menuitem", { name: "Move to Score profile", exact: true })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(fieldActions).toBeFocused();
  await fieldActions.click();
  await page.getByRole("menuitem", { name: "Reset to A4 portrait", exact: true }).click();
  await expect(customField).toHaveCount(0);
  await expect(pageSize).toHaveText("A4");
});

test("edits a part's title-page policy in Layout rather than the toolbar", async ({ page }) => {
  await openEditor(page);
  await page.getByRole("button", { name: "Engrave", exact: true }).click();
  await page.getByRole("button", { name: /^Select score or part:/ }).click();
  await page.getByRole("button", { name: /^Flute 1 Part profile/ }).click();

  const toolbar = page.getByRole("group", { name: "Engrave layout" });
  await expect(toolbar.getByRole("combobox")).toHaveCount(0);
  await expect(toolbar.getByRole("button", { name: "System break" })).toBeVisible();
  await expect(toolbar.getByRole("button", { name: "Page break" })).toBeVisible();

  const layout = page.getByTestId("layout-style-panel");
  const pageTurns = layout.getByRole("button", { name: "Page turns", exact: true });
  await pageTurns.click();
  await pageTurns.evaluate(async (trigger) => {
    const content = document.getElementById(trigger.getAttribute("aria-controls") ?? "");
    if (!content) throw new Error("Page turns content is missing");
    await Promise.all(content.getAnimations().map((animation) => animation.finished));
  });
  const titlePage = layout.getByRole("combobox", { name: "Title page", exact: true });
  await titlePage.scrollIntoViewIfNeeded();
  await titlePage.click();
  await page.getByRole("option", { name: "Always", exact: true }).click();
  await expect(titlePage).toHaveText("Always");

  await page.getByRole("button", { name: /^Select score or part:/ }).click();
  await page.getByRole("button", { name: /^Flute 2 Part profile/ }).click();
  await expect(titlePage).toHaveText("Auto — use when the turn plan wins");
  await page.getByRole("button", { name: /^Select score or part:/ }).click();
  await page.getByRole("button", { name: /^Flute 1 Part profile/ }).click();
  await expect(titlePage).toHaveText("Always");
});

test("keeps Setup content and actions aligned with and without scrolling", async ({ page }) => {
  await page.setViewportSize({ width: 1400, height: 500 });
  await openEditor(page);
  await page.getByRole("button", { name: "Setup", exact: true }).click();
  const scoreSwitcherHint = page.getByRole("button", { name: "Got it" });
  if (await scoreSwitcherHint.isVisible()) await scoreSwitcherHint.click();

  const projectMetrics = async () => {
    await page.getByRole("tab", { name: "Project" }).click();
    return page.getByRole("tabpanel").evaluate((panel) => {
      const scroll = panel.querySelector<HTMLElement>(".viritura-scroll");
      const input = panel.querySelector<HTMLInputElement>("input");
      if (!scroll || !input) throw new Error("Project controls are missing");
      const bounds = panel.getBoundingClientRect();
      const field = input.getBoundingClientRect();
      return {
        left: field.left - bounds.left,
        right: bounds.right - field.right,
        overflow: scroll.scrollHeight > scroll.clientHeight,
      };
    });
  };

  const checkList = async (
    tab: "Instruments" | "Scores",
    action: string,
    project: { left: number; right: number; overflow: boolean },
  ) => {
    await page.getByRole("tab", { name: tab }).click();
    const scroll = page.getByRole("tabpanel").locator(".viritura-scroll");
    const metrics = () =>
      page.getByRole("tabpanel").evaluate((panel, kind) => {
        const list = panel.querySelector<HTMLElement>(".viritura-scroll");
        const label = list?.firstElementChild?.querySelector("span");
        const button = list?.querySelector("button");
        const row = kind === "Instruments" ? button?.parentElement : button;
        const footer = Array.from(panel.querySelectorAll("button")).find((item) =>
          item.textContent?.startsWith(kind === "Instruments" ? "Add instrument" : "Add score"),
        );
        if (!list || !label || !row || !footer) throw new Error("Setup list controls are missing");
        const bounds = panel.getBoundingClientRect();
        const rowBounds = row.getBoundingClientRect();
        const footerBounds = footer.getBoundingClientRect();
        return {
          rowLeft: rowBounds.left - bounds.left,
          rowRight: bounds.right - rowBounds.right,
          labelLeft: label.getBoundingClientRect().left - bounds.left,
          footerLeft: footerBounds.left - bounds.left,
          footerRight: bounds.right - footerBounds.right,
          overflow: list.scrollHeight > list.clientHeight,
        };
      }, tab);
    for (const hover of [false, true]) {
      if (hover) await scroll.hover();
      const result = await metrics();
      expect(Math.abs(result.rowLeft - result.rowRight)).toBeLessThan(1);
      expect(Math.abs(result.labelLeft - project.left)).toBeLessThan(1);
      expect(Math.abs(result.footerLeft - project.left)).toBeLessThan(1);
      expect(Math.abs(result.footerRight - project.right)).toBeLessThan(1);
      expect(result.overflow).toBe(project.overflow);
    }
    await expect(page.getByRole("button", { name: action })).toBeVisible();
  };

  const short = await projectMetrics();
  expect(short.overflow).toBe(true);
  expect(Math.abs(short.left - short.right)).toBeLessThan(1);
  await checkList("Instruments", "Add instrument…", short);
  await page.getByRole("button", { name: "Flute 1", exact: true }).click();
  const detailInsets = await page.getByRole("combobox", { name: "Chord symbols" }).evaluate((control) => {
    const panel = control.closest('[role="tabpanel"]');
    if (!panel) throw new Error("Instrument details have no panel");
    const bounds = panel.getBoundingClientRect();
    const field = control.getBoundingClientRect();
    return { left: field.left - bounds.left, right: bounds.right - field.right };
  });
  expect(detailInsets.left).toBeGreaterThan(short.left);
  expect(Math.abs(detailInsets.right - short.right)).toBeLessThan(1);
  await checkList("Scores", "Add score", short);
  await page.getByRole("button", { name: "Add score" }).click();
  await expect(page.getByRole("menuitem", { name: "Full score" })).toBeVisible();
  await page.keyboard.press("Escape");

  await page.setViewportSize({ width: 1400, height: 1800 });
  const tall = await projectMetrics();
  expect(tall.overflow).toBe(false);
  expect(Math.abs(tall.left - tall.right)).toBeLessThan(1);
  expect(Math.abs(tall.left - short.left)).toBeLessThan(1);
  expect(Math.abs(tall.right - short.right)).toBeLessThan(1);
  await checkList("Instruments", "Add instrument…", tall);
  await checkList("Scores", "Add score", tall);
});

test("keeps export format labels aligned when the selection changes", async ({ page }) => {
  await openEditor(page);
  await page.getByRole("button", { name: "Publish", exact: true }).click();
  const format = page.getByRole("combobox", { name: "Export format" });

  for (const selected of ["PDF", "WAV"]) {
    await format.click();
    const options = page.getByRole("option");
    await expect(options).toHaveText(["PDF", "MusicXML", "MNX", "MIDI", "MP3", "WAV"]);
    for (const name of ["MusicXML", "MNX", "MIDI"]) {
      await expect(page.getByRole("option", { name })).toHaveAttribute("aria-disabled", "true");
    }
    await expect(page.getByRole("option", { name: selected })).toHaveAttribute("data-state", "checked");
    await expect(options.filter({ has: page.locator("svg") })).toHaveCount(1);
    const offsets = await options.evaluateAll((elements) =>
      elements.map((option) => {
        const labelId = option.getAttribute("aria-labelledby");
        const label = labelId ? document.getElementById(labelId) : null;
        if (!label) throw new Error("Select option has no label");
        return label.getBoundingClientRect().left - option.getBoundingClientRect().left;
      }),
    );
    expect(Math.max(...offsets) - Math.min(...offsets)).toBeLessThan(1);
    if (selected === "PDF") await page.getByRole("option", { name: "WAV" }).click();
    else await page.keyboard.press("Escape");
  }

  await expect(page.getByRole("textbox", { name: "Filename pattern" })).toHaveValue("%TITLE% - %PART%");
  await page.getByRole("combobox", { name: "WAV bit depth" }).click();
  await expect(page.getByRole("option")).toHaveText(["16-bit", "24-bit", "32-bit float"]);
  await page.getByRole("option", { name: "16-bit" }).click();
  await expect(page.getByRole("combobox", { name: "WAV bit depth" })).toHaveText("16-bit");

  await format.click();
  await page.getByRole("option", { name: "MP3" }).click();
  await page.getByRole("combobox", { name: "MP3 bitrate" }).click();
  await expect(page.getByRole("option")).toHaveText(["128 kbps", "192 kbps", "256 kbps", "320 kbps"]);
  await page.getByRole("option", { name: "320 kbps" }).click();
  await expect(page.getByRole("combobox", { name: "MP3 bitrate" })).toHaveText("320 kbps");
});

test("keeps a select badge in place when its option is selected", async ({ page }) => {
  await openEditor(page);
  await page.getByRole("button", { name: "Setup", exact: true }).click();
  await page.getByRole("tab", { name: "Instruments" }).click();
  await page.getByRole("button", { name: "Trumpet in C 1", exact: true }).click();
  await page.getByRole("button", { name: "Customize tuning" }).click();

  const preset = page.getByRole("combobox", { name: "Transposition preset" });
  const defaultOption = page.getByRole("option", { name: "Trumpet in C", exact: true });
  const badgeInset = () =>
    defaultOption.getByText("Default", { exact: true }).evaluate((badge) => {
      const option = badge.closest('[role="option"]');
      if (!option) throw new Error("Select badge has no option");
      return option.getBoundingClientRect().right - badge.getBoundingClientRect().right;
    });

  await preset.click();
  await expect(defaultOption).toHaveAttribute("data-state", "checked");
  const selectedInset = await badgeInset();
  await page.getByRole("option", { name: "Trumpet in B♭", exact: true }).click();
  await preset.click();
  await expect(defaultOption).toHaveAttribute("data-state", "unchecked");
  expect(Math.abs(selectedInset - (await badgeInset()))).toBeLessThan(1);
});

test("keeps export actions visible while panel settings scroll", async ({ page }) => {
  await page.setViewportSize({ width: 1400, height: 500 });
  await openEditor(page);
  await page.getByRole("button", { name: "Publish", exact: true }).click();

  for (const format of ["PDF", "MP3"]) {
    if (format !== "PDF") {
      await page.getByRole("combobox", { name: "Export format" }).click();
      await page.getByRole("option", { name: format }).click();
    }
    const action = page.getByRole("button", { name: format === "PDF" ? /^Export \d+ layouts$/ : "Export MP3" });
    await expect(action).toBeInViewport();
    const before = await action.boundingBox();
    if (!before) throw new Error("Export action has no bounds");
    const scrolled = await page.getByRole("textbox", { name: "Filename pattern" }).evaluate((input) => {
      for (let parent = input.parentElement; parent; parent = parent.parentElement) {
        if (getComputedStyle(parent).overflowY !== "auto") continue;
        parent.scrollTop = parent.scrollHeight - parent.clientHeight;
        return parent.scrollTop;
      }
      throw new Error("Export settings have no scrolling container");
    });
    expect(scrolled).toBeGreaterThan(0);
    await expect(action).toBeInViewport();
    const after = await action.boundingBox();
    if (!after) throw new Error("Export action has no bounds after scrolling");
    expect(Math.abs(after.y - before.y)).toBeLessThan(1);
  }
});
