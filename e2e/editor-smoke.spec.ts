import { expect, test, type Page, type Route } from "@playwright/test";

const TEST_API_PATTERNS = [
  "**/__test-api/auth/**",
  "http://api.*.localhost/auth/**",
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

for (const fullscreenFocus of [true, false]) {
  test(`fullscreen ${fullscreenFocus ? "focuses on the score" : "keeps the workspace chrome"}`, async ({ page }) => {
    await page.addInitScript((focus) => {
      localStorage.setItem("viritura.workspace.docking", JSON.stringify({ fullscreenFocus: focus }));
    }, fullscreenFocus);
    await openEditor(page);
    const zone = page.locator("[data-workspace-status-zone]");
    const statusChrome = zone.locator(":scope > *");
    const panel = page.locator("[data-workspace-panel='write-left']");
    const activity = page.getByRole("button", { name: "Publish", exact: true });
    const viewMode = zone.getByRole("button", { name: "View mode" });

    await expect(panel).toBeVisible();
    await expect(activity).toBeVisible();
    await viewMode.click();
    const responsive = page.getByRole("option", { name: "Responsive", exact: true });
    await expect(responsive.locator("svg.lucide-layout-template")).toBeVisible();
    await responsive.click();
    await expect(viewMode).toHaveText("Responsive");
    expect(await page.evaluate(() => Boolean(document.fullscreenElement))).toBe(false);

    await zone.getByRole("button", { name: "Enter fullscreen" }).click();
    const exit = zone.getByRole("button", { name: "Exit fullscreen" });
    await expect(exit).toBeAttached();
    if (fullscreenFocus) {
      await expect(panel).toBeHidden();
      await expect(activity).toBeHidden();
      await page.mouse.move(400, 300);
      await expect(statusChrome).toHaveCSS("opacity", "0");
      const viewport = page.viewportSize();
      if (!viewport) throw new Error("Missing editor viewport");
      await page.mouse.move(viewport.width / 2, viewport.height - 4);
    } else {
      await expect(panel).toBeVisible();
      await expect(activity).toBeVisible();
    }
    await expect(statusChrome).toHaveCSS("opacity", "1");
    await expect(viewMode).toHaveText("Responsive");
    await exit.click();
    await expect(zone.getByRole("button", { name: "Enter fullscreen" })).toBeVisible();
    await expect(panel).toBeVisible();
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
  await writeGrip.click();
  await page.getByRole("button", { name: "Dock bottom" }).click();
  const panel = workspace.locator("[data-workspace-panel='write-left']");
  await expect(panel).toHaveAttribute("data-side", "bottom");
  await writeGrip.click();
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

    const slider = zone.getByRole("slider", { name: "Zoom slider" });
    await expect(slider).toHaveAttribute("aria-orientation", "vertical");
    const track = await slider.boundingBox();
    if (!track) throw new Error("Missing vertical zoom slider");
    expect(track.height).toBeGreaterThan(track.width);
    await slider.click({ position: { x: track.width / 2, y: track.height - 5 } });
    const lowZoom = Number(await slider.inputValue());
    await slider.click({ position: { x: track.width / 2, y: 5 } });
    await expect.poll(async () => Number(await slider.inputValue())).toBeGreaterThan(lowZoom);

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

  await panel.getByRole("button", { name: "Move Export panel" }).click();
  const popupPromise = page.waitForEvent("popup");
  await page.getByRole("button", { name: "Open in separate window" }).click();
  const popup = await popupPromise;
  const format = popup.getByRole("combobox", { name: "Export format" });
  await format.click();
  await popup.getByRole("option", { name: "MIDI", exact: true }).click();
  await expect(format).toHaveText("MIDI");
  await popup.getByRole("button", { name: "Return to editor" }).click();

  await expect(panel.getByRole("combobox", { name: "Export format" })).toHaveText("MIDI");
  await panel.getByRole("button", { name: "Move Export panel" }).click();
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
    await grip.click();
    await page.getByRole("button", { name: `Dock ${side}` }).click();
    await settle();
  };
  const box = async (item: typeof status) => {
    const bounds = await item.boundingBox();
    if (!bounds) throw new Error(`Missing dock item: ${item}`);
    return bounds;
  };
  const drag = async (grip: typeof statusGrip, x: number, y: number) => {
    const start = await box(grip);
    await page.mouse.move(start.x + start.width / 2, start.y + start.height / 2);
    await page.mouse.down();
    await page.mouse.move(x, y, { steps: 12 });
    await expect(page.locator("[data-insertion]")).toBeVisible();
    const lifted = page.locator("[data-dock-dragging]");
    await expect(lifted).toHaveCount(1);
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
  await drag(exportGrip, layoutBottom.x + layoutBottom.width / 4, layoutBottom.y + layoutBottom.height / 2);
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

  await statusGrip.click();
  await page.getByRole("button", { name: "Move below panels" }).click();
  await settle();
  expect((await box(status)).y).toBeGreaterThan((await box(exportPanel)).y);
});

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
