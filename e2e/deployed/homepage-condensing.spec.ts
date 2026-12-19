import { expect, test, type Locator, type Page } from "@playwright/test";

const WEBSITE_URL = process.env.VIRITURA_WEBSITE_URL ?? "https://viritura.com";
const BLACK_HEAD = "\uE0A4";
const HALF_HEAD = "\uE0A3";
const AUGMENTATION_DOT = "\uE1E7";

interface Glyph {
  readonly text: string;
  readonly x: number;
  readonly y: number;
}

interface DemoWindow extends Window {
  scoreDemoHeads: (button: HTMLElement) => Glyph[];
  scoreDemoInk: (canvas: HTMLCanvasElement) => Glyph[];
}

async function openDemo(page: Page) {
  await page.addInitScript(
    (glyphs) => {
      // Measure the actual engraved canvas, not the editor's status message or source model.
      const heads = new WeakMap<HTMLCanvasElement, Map<string, Glyph>>();
      const width = Object.getOwnPropertyDescriptor(HTMLCanvasElement.prototype, "width")!;
      const setWidth = width.set!;
      Object.defineProperty(HTMLCanvasElement.prototype, "width", {
        ...width,
        set(this: HTMLCanvasElement, value: number) {
          heads.delete(this);
          setWidth.call(this, value);
        },
      });
      const fillText = CanvasRenderingContext2D.prototype.fillText;
      CanvasRenderingContext2D.prototype.fillText = function (text, x, y, maxWidth) {
        if (glyphs.includes(text) && this.canvas.closest(".score-demo-board")) {
          const point = this.getTransform().transformPoint({ x, y });
          const previous = heads.get(this.canvas) ?? new Map<string, Glyph>();
          // The painter redraws the display list under a separate clip for each staff.
          previous.set(`${point.x},${point.y}`, { text, x: point.x, y: point.y });
          heads.set(this.canvas, previous);
        }
        if (maxWidth === undefined) fillText.call(this, text, x, y);
        else fillText.call(this, text, x, y, maxWidth);
      };
      (window as DemoWindow).scoreDemoInk = (canvas) => [...(heads.get(canvas)?.values() ?? [])];
      (window as DemoWindow).scoreDemoHeads = (button) => {
        const canvas = button.closest(".score-demo-board")!.querySelector("canvas")!;
        const board = canvas.getBoundingClientRect();
        const bar = button.getBoundingClientRect();
        return [...(heads.get(canvas)?.values() ?? [])]
          .map(({ text, x, y }) => ({
            text,
            x: (x * board.width) / canvas.width + board.x - bar.x,
            y: (y * board.height) / canvas.height + board.y - bar.y,
          }))
          .filter(({ x, y }) => x >= -1 && x < bar.width && y >= 0 && y <= bar.height)
          .sort((a, b) => a.x - b.x || a.y - b.y);
      };
    },
    [HALF_HEAD, BLACK_HEAD, AUGMENTATION_DOT, "a 2", "1.", "2.", "Trombone", "1", "2", "Bass Trombone", "Tuba"],
  );
  await page.goto(WEBSITE_URL);
  const demo = page.getByRole("region", { name: "Edit any view. Keep one score." });
  await demo.locator("#score-demo").scrollIntoViewIfNeeded();
  const bar = (staff: string, number = 6) =>
    demo.getByRole("button", { name: `${staff}, ${number ? `bar ${number}` : "the pickup"}`, exact: true });
  await expect(bar("Trombones 1.2")).toBeAttached({ timeout: 45_000 });
  // The bass trombone and tuba start bar six an octave apart.
  const [upper, lower] = await heads(bar("B. Tbn. + Tuba"));
  const pitchStep = Math.abs(upper!.y - lower!.y) / 7;
  const notePosition = async (staff: Locator, pitchSteps = 0) => {
    const note = (await heads(staff)).sort((a, b) => b.y - a.y)[0]!;
    return { x: note.x + pitchStep, y: note.y - pitchSteps * pitchStep };
  };
  return { demo, bar, notePosition, pitchStep };
}

async function heads(staff: Locator, text = HALF_HEAD): Promise<Glyph[]> {
  return staff.evaluate(
    (button, glyph) => (window as DemoWindow).scoreDemoHeads(button).filter(({ text }) => text === glyph),
    text,
  );
}

async function expectHeads(staves: Locator[], counts: number[], text = HALF_HEAD) {
  await expect
    .poll(async () => Promise.all(staves.map(async (staff) => (await heads(staff, text)).length)))
    .toEqual(counts);
}

test("the bass trombone and tuba share stems in the opening octave chords", async ({ page }) => {
  const { bar, pitchStep } = await openDemo(page);
  for (const [measure, headType] of [
    [0, BLACK_HEAD],
    [6, HALF_HEAD],
    [6, BLACK_HEAD],
  ] as const) {
    const staff = bar("B. Tbn. + Tuba", measure);
    const pair = await heads(staff, headType);
    expect(pair).toHaveLength(2);
    const [upper, lower] = pair.sort((a, b) => a.y - b.y);
    expect(lower!.y - upper!.y).toBeCloseTo(pitchStep * 7);
    const sharedStem = await staff.evaluate(
      (button, { upper, lower, pitchStep }) => {
        const canvas = button.closest(".score-demo-board")!.querySelector("canvas")!;
        const board = canvas.getBoundingClientRect();
        const bar = button.getBoundingClientRect();
        const scaleX = canvas.width / board.width;
        const scaleY = canvas.height / board.height;
        const x = Math.floor((bar.left - board.left + upper!.x - 1) * scaleX);
        const y = Math.ceil((bar.top - board.top + upper!.y + pitchStep) * scaleY);
        const width = Math.ceil(pitchStep * 3 * scaleX);
        const height = Math.floor((lower!.y - upper!.y - 2 * pitchStep) * scaleY);
        const pixels = canvas.getContext("2d")!.getImageData(x, y, width, height).data;
        // One ink column must bridge the noteheads; horizontal staff lines alone cannot do it.
        return Array.from({ length: width }, (_, col) =>
          Array.from({ length: height }, (_, row) => pixels[(row * width + col) * 4 + 3]! > 32).every(Boolean),
        ).some(Boolean);
      },
      { upper, lower, pitchStep },
    );
    expect(sharedStem, `shared stem in ${measure ? `bar ${measure}` : "the pickup"}`).toBe(true);
  }
});

test("the upper condensed staff supports all three routes and follows blue-staff edits", async ({ page }) => {
  const { demo, bar, notePosition } = await openDemo(page);
  await expect(demo.locator(".score-demo-copy")).toContainText(
    "Pan with a middle-button drag, Shift-drag, or Shift-scroll.",
  );
  const board = await demo.locator(".score-demo-board").boundingBox();
  expect(board!.height).toBeLessThan(page.viewportSize()!.height);
  const edgeInk = await demo.locator(".score-demo-board canvas").evaluate((canvas: HTMLCanvasElement) => {
    const ctx = canvas.getContext("2d")!;
    const { width, height } = canvas;
    const hasInk = (y: number) =>
      ctx.getImageData(0, y, width, 3).data.some((value, index) => index % 4 === 3 && value > 0);
    return { top: hasInk(0), bottom: hasInk(height - 3) };
  });
  expect(edgeInk).toEqual({ top: false, bottom: false });
  const labelInk = await demo
    .locator(".score-demo-board canvas")
    .evaluate((canvas: HTMLCanvasElement) => (window as DemoWindow).scoreDemoInk(canvas));
  const name = labelInk.find(({ text }) => text === "Trombone")!;
  const upperNumber = labelInk.find(({ text, x, y }) => text === "1" && x > name.x && y < name.y)!;
  const lowerNumber = labelInk.find(({ text, x, y }) => text === "2" && x === upperNumber.x && y > name.y)!;
  expect(name.y).toBeCloseTo((upperNumber.y + lowerNumber.y) / 2);
  const bass = labelInk.find(({ text }) => text === "Bass Trombone")!;
  const tuba = labelInk.find(({ text, y }) => text === "Tuba" && y > bass.y)!;
  expect(tuba.x).toBe(bass.x);
  const black = bar("Trombones 1.2");
  const first = bar("Trombone 1");
  const second = bar("Trombone 2");
  const staves = [black, first, second];
  await expectHeads(staves, [2, 1, 1]);

  const half = demo.getByRole("button", { name: "Half note", exact: true });
  const dot = demo.getByRole("button", { name: "Augmentation dot", exact: true });
  await expect(half).toHaveText("\uECA3");
  await expect(demo.getByRole("button", { name: "Quarter note", exact: true })).toHaveText("\uECA5");
  await expect(demo.getByRole("button", { name: "Dotted half note", exact: true })).toHaveCount(0);
  const [noteIcon, dotIcon] = await dot
    .locator("svg text")
    .evaluateAll((glyphs) => glyphs.map((glyph) => glyph.getBoundingClientRect().toJSON()));
  expect(dotIcon.x).toBeGreaterThan(noteIcon.right);
  await half.click();
  await dot.click();
  await expect(half).toHaveAttribute("aria-pressed", "true");
  await expect(dot).toHaveAttribute("aria-pressed", "true");
  const position = await notePosition(black);
  await black.hover({ position });
  await expect(black.locator(".score-demo-ghost")).toContainText(AUGMENTATION_DOT);
  await black.click({ position });
  await expectHeads(staves, [1, 1, 1]);
  await expectHeads(staves, [1, 1, 1], AUGMENTATION_DOT);

  await demo.getByRole("button", { name: "1. Write to the upper player", exact: true }).click();
  await black.click({ position: await notePosition(black, 2) });
  await expectHeads(staves, [2, 1, 1]);
  // Replace the upper player's note by clicking the lower player's existing notehead.
  await black.click({ position: await notePosition(black) });
  await expectHeads(staves, [1, 1, 1]);

  await demo.getByRole("button", { name: "2. Write to the lower player", exact: true }).click();
  await black.click({ position: await notePosition(black, -2) });
  await expectHeads(staves, [2, 1, 1]);

  // A blue staff ignores the black-staff route. Match the upper player's pitch again.
  await second.click({ position: await notePosition(second, 2) });
  await expectHeads(staves, [1, 1, 1]);
  await first.click({ position: await notePosition(first, 2) });
  await expectHeads(staves, [2, 1, 1]);

  await demo.getByRole("button", { name: "Select", exact: true }).click();
  await second.click({ position: await notePosition(second) });
  const halo = second.locator(".score-demo-note-selection text");
  await expect(halo).toHaveText(HALF_HEAD);
  await expect(halo).toHaveCSS("fill", "rgb(66, 133, 244)");
  await expect(halo).toHaveCSS("stroke", "rgba(66, 133, 244, 0.145)");
  await second.press("Delete");
  await expectHeads(staves, [1, 1, 0]);

  await black.click({ position: await notePosition(black) });
  await demo.getByRole("button", { name: "Delete note", exact: true }).click();
  await expectHeads(staves, [0, 0, 0]);
  await demo.getByRole("button", { name: "Reset score", exact: true }).click();
  await expectHeads(staves, [2, 1, 1]);
});

test("the lower condensed staff routes to bass trombone and tuba without touching the upper pair", async ({ page }) => {
  const { demo, bar, notePosition } = await openDemo(page);
  const black = bar("B. Tbn. + Tuba");
  const bass = bar("Bass Trombone");
  const tuba = bar("Tuba");
  const staves = [black, bass, tuba, bar("Trombones 1.2")];
  await expectHeads(staves, [2, 1, 1, 2]);

  await demo.getByRole("button", { name: "Half note", exact: true }).click();
  await demo.getByRole("button", { name: "Augmentation dot", exact: true }).click();
  await black.click({ position: await notePosition(black, 4) });
  await expectHeads(staves, [1, 1, 1, 2]);
  await demo.getByRole("button", { name: "2. Write to the lower player", exact: true }).click();
  await black.click({ position: await notePosition(black, -2) });
  await expectHeads(staves, [2, 1, 1, 2]);
  await demo.getByRole("button", { name: "Select", exact: true }).click();
  await black.click({ position: await notePosition(black) });
  await black.press("Backspace");
  await expectHeads(staves, [1, 1, 0, 2]);
});

test("the augmentation dot adds and removes a dot without changing the selected note length", async ({ page }) => {
  const { demo, bar, notePosition, pitchStep } = await openDemo(page);
  const blue = bar("Trombone 1");
  const quarter = demo.getByRole("button", { name: "Quarter note", exact: true });
  const dot = demo.getByRole("button", { name: "Augmentation dot", exact: true });
  await quarter.click();
  await dot.click();
  await blue.click({ position: await notePosition(blue) });
  await expectHeads([blue], [1], AUGMENTATION_DOT);

  await dot.click();
  await expect(dot).toHaveAttribute("aria-pressed", "false");
  await expect(quarter).toHaveAttribute("aria-pressed", "true");
  const [head] = await heads(blue, BLACK_HEAD);
  await blue.click({ position: { x: head!.x + pitchStep, y: head!.y } });
  await expectHeads([blue], [0], AUGMENTATION_DOT);
  await expectHeads([blue], [1], BLACK_HEAD);

  await dot.click();
  await demo.getByRole("button", { name: "Eighth note", exact: true }).click();
  await expect(dot).toHaveAttribute("aria-pressed", "false");
});

test("the note-entry ruler highlights the ghost note’s writable position", async ({ page }) => {
  const { demo, bar, notePosition } = await openDemo(page);
  const staff = bar("Trombones 1.2");
  await demo.getByRole("button", { name: "Quarter note", exact: true }).click();
  await staff.hover({ position: await notePosition(staff) });
  const ruler = staff.locator(".score-demo-ruler");
  await expect(ruler).toBeVisible();
  const tick = await ruler.evaluate((canvas: HTMLCanvasElement) => {
    const ghost = canvas.parentElement!.querySelector<SVGTextElement>(".score-demo-ghost text")!;
    const noteX = new DOMPoint(ghost.x.baseVal[0]!.value, 0).matrixTransform(ghost.getScreenCTM()!).x;
    const rect = canvas.getBoundingClientRect();
    const { width, height } = canvas;
    const pixels = canvas.getContext("2d")!.getImageData(0, 0, width, height).data;
    let activeX: number | undefined;
    let grayInk = false;
    for (let i = 0; i < pixels.length; i += 4) {
      if (pixels[i + 3]! < 24) continue;
      if (pixels[i + 2]! > pixels[i]! * 2) activeX ??= rect.left + ((i / 4) % width) * (rect.width / width);
      else grayInk = true;
    }
    return { delta: activeX === undefined ? Infinity : Math.abs(noteX - activeX), grayInk };
  });
  expect(tick.grayInk).toBe(true);
  expect(tick.delta).toBeLessThan(2);
  await demo.getByRole("button", { name: "Select", exact: true }).click();
  await expect(ruler).toHaveCount(0);
});

test("writing over a solo onset joins just that beat, and a blue edit splits it again", async ({ page }) => {
  const { demo, bar, pitchStep } = await openDemo(page);
  const black = bar("Trombones 1.2", 7);
  const first = bar("Trombone 1", 7);
  const second = bar("Trombone 2", 7);
  const staves = [black, first, second];
  await expectHeads(staves, [4, 3, 4], BLACK_HEAD);
  await expect.poll(async () => (await heads(black, "2.")).length).toBe(1);

  await demo.getByRole("button", { name: "Quarter note", exact: true }).click();
  const solo = (await heads(black, BLACK_HEAD)).at(-1)!;
  await black.click({ position: { x: solo.x + pitchStep, y: solo.y } });
  await expectHeads(staves, [4, 4, 4], BLACK_HEAD);
  await expect.poll(async () => (await heads(black, "2.")).length).toBe(0);

  const last = (await heads(first, BLACK_HEAD)).at(-1)!;
  await first.click({ position: { x: last.x + pitchStep, y: last.y - pitchStep } });
  await expectHeads(staves, [5, 4, 4], BLACK_HEAD);
  await demo.getByRole("button", { name: "Select", exact: true }).click();
  const [upper, lower] = (await heads(black, BLACK_HEAD)).slice(-2).sort((a, b) => a.y - b.y);
  await black.click({ position: { x: upper!.x + pitchStep, y: upper!.y } });
  await expect(demo.getByRole("status")).toContainText("Trombone 1");
  await black.click({ position: { x: lower!.x + pitchStep, y: lower!.y } });
  await expect(demo.getByRole("status")).toContainText("Trombone 2");
  await black.press("Delete");
  await expectHeads(staves, [4, 4, 3], BLACK_HEAD);
});

test("pans with the middle button, Shift-drag, and Shift-scroll without writing a note", async ({ page }) => {
  const { demo, bar } = await openDemo(page);
  const scroll = demo.locator(".score-demo-scroll");
  const left = () => scroll.evaluate((element) => element.scrollLeft);
  const target = bar("Trombones 1.2", 7);
  await demo.getByRole("button", { name: "Quarter note", exact: true }).click();
  await target.scrollIntoViewIfNeeded();
  const box = (await target.boundingBox())!;
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;
  for (const button of ["middle", "left"] as const) {
    const before = await left();
    if (button === "left") await page.keyboard.down("Shift");
    await page.mouse.move(x, y);
    await page.mouse.down({ button });
    await expect(scroll).toHaveAttribute("data-panning", "true");
    await page.mouse.move(x - 100, y, { steps: 4 });
    if (button === "left") await page.keyboard.up("Shift");
    await page.mouse.up({ button });
    await expect.poll(left).toBeGreaterThan(before + 60);
    await expect(scroll).toHaveAttribute("data-panning", "false");
  }
  const before = await left();
  await page.keyboard.down("Shift");
  await page.mouse.wheel(0, 100);
  await page.keyboard.up("Shift");
  await expect.poll(left).toBeGreaterThan(before + 60);
  await expect(demo.getByRole("button", { name: "Reset score" })).toBeDisabled();
});
