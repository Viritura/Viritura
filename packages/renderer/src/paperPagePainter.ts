import { commandBoundsTable } from "./renderCommandBounds";
import type { DisplayList } from "./wasm";

/**
 * Paint a paper-textured page rectangle using the canonical --paper-shadow
 * recipe from packages/ui/src/tokens.css. This is the same shadow stack
 * used on palette tiles, radial menu wedges, library cards, and the Paper
 * component — so the score canvas matches the rest of the surface system.
 *
 * CSS recipe (light theme):
 *   0 0.5px 1px   rgba(80,  60, 30, 0.14)
 *   0 1.5px 3px  -1 rgba(120, 90, 40, 0.14)
 *   0 4px   8px  -3 rgba(140,110, 50, 0.10)
 *   inset 0 1px 0 rgba(255,255,255,0.9)        // lit rim
 *   inset 0 0  0 1px rgba(120,100, 60, 0.10)   // edge stroke
 *
 * Canvas 2D shadow API has no `spread`. We approximate a negative spread
 * by shrinking the rect that *casts* the shadow (the shadow footprint
 * gets smaller while staying centered), then paint the real page fill on
 * top with shadows disabled.
 */

interface ShadowLayer {
  offsetX: number;
  offsetY: number;
  blur: number;
  spread: number; // negative = footprint smaller than page rect
  color: string;
}

interface PaperShadowRecipe {
  cast: ShadowLayer[];
  rimColor: string; // inset 0 1px 0
  edgeStrokeColor: string; // inset 0 0 0 1px
}

const LIGHT_RECIPE: PaperShadowRecipe = {
  cast: [
    { offsetX: 0, offsetY: 0.5, blur: 1, spread: 0, color: "rgba(80, 60, 30, 0.14)" },
    { offsetX: 0, offsetY: 1.5, blur: 3, spread: -1, color: "rgba(120, 90, 40, 0.14)" },
    { offsetX: 0, offsetY: 4, blur: 8, spread: -3, color: "rgba(140, 110, 50, 0.10)" },
  ],
  rimColor: "rgba(255, 255, 255, 0.9)",
  edgeStrokeColor: "rgba(120, 100, 60, 0.10)",
};

const DARK_RECIPE: PaperShadowRecipe = {
  cast: [
    { offsetX: 0, offsetY: 0.5, blur: 1, spread: 0, color: "rgba(0, 0, 0, 0.40)" },
    { offsetX: 0, offsetY: 1.5, blur: 3, spread: -1, color: "rgba(20, 14, 4, 0.40)" },
    { offsetX: 0, offsetY: 4, blur: 8, spread: -3, color: "rgba(30, 20, 8, 0.32)" },
  ],
  rimColor: "rgba(255, 235, 200, 0.10)",
  edgeStrokeColor: "rgba(0, 0, 0, 0.35)",
};

/** Bounding extent (px) the shadow paints past the page rect on each side. */
export const PAPER_SHADOW_MARGIN = 12;
export const HORIZON_PAPER_PADDING = 20;

export interface HorizonPaperGeometry {
  x: number;
  y: number;
  width: number;
  height: number;
  /** Symmetric vertical extent centered on the paper and its music ink. */
  contentHeight: number;
}

interface InkBounds {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

interface DeferredInk extends InkBounds {
  elementId: string;
}

/**
 * Ink of one command list. Glyph and text commands defer to their element's
 * precise engine bbox, which may live in another retained segment, so those
 * without a local bbox stay pending until every segment is known.
 */
interface InkSummary {
  bounds: InkBounds | null;
  bboxIds: ReadonlySet<string>;
  deferred: DeferredInk[];
}

interface CachedInkSummary {
  commandCount: number;
  elementIds: DisplayList["elementIds"];
  elementBboxes: DisplayList["elementBboxes"];
  summary: InkSummary;
}

const inkSummaries = new WeakMap<DisplayList["commands"], CachedInkSummary>();

function growInk(bounds: InkBounds | null, x: number, y: number, x2: number, y2: number): InkBounds {
  if (!bounds) return { minX: x, minY: y, maxX: x2, maxY: y2 };
  bounds.minX = Math.min(bounds.minX, x);
  bounds.minY = Math.min(bounds.minY, y);
  bounds.maxX = Math.max(bounds.maxX, x2);
  bounds.maxY = Math.max(bounds.maxY, y2);
  return bounds;
}

function contains(bounds: InkBounds | null, x: number, y: number, x2: number, y2: number): boolean {
  return bounds !== null && x >= bounds.minX && y >= bounds.minY && x2 <= bounds.maxX && y2 <= bounds.maxY;
}

function inkSummary(displayList: DisplayList): InkSummary {
  const cached = inkSummaries.get(displayList.commands);
  if (
    cached &&
    cached.commandCount === displayList.commands.length &&
    cached.elementIds === displayList.elementIds &&
    cached.elementBboxes === displayList.elementBboxes
  ) {
    return cached.summary;
  }
  const summary = measureInkSummary(displayList);
  inkSummaries.set(displayList.commands, {
    commandCount: displayList.commands.length,
    elementIds: displayList.elementIds,
    elementBboxes: displayList.elementBboxes,
    summary,
  });
  return summary;
}

function measureInkSummary(displayList: DisplayList): InkSummary {
  let bounds: InkBounds | null = null;
  const bboxIds = new Set<string>();
  for (const element of displayList.elementBboxes ?? []) {
    const { x, y, width, height } = element.bbox;
    bounds = growInk(bounds, x, y, x + width, y + height);
    bboxIds.add(element.elementId);
  }

  // Ink already inside the running extent cannot move it, so only the few
  // commands that would grow it need the precise-bbox membership check.
  const table = commandBoundsTable(displayList.commands);
  const elementIds = displayList.elementIds;
  const deferred: DeferredInk[] = [];
  for (let index = 0; index < displayList.commands.length; index++) {
    const o = index * 4;
    const x = table[o]!;
    if (Number.isNaN(x)) continue;
    const y = table[o + 1]!;
    const x2 = table[o + 2]!;
    const y2 = table[o + 3]!;
    if (contains(bounds, x, y, x2, y2)) continue;
    const type = displayList.commands[index]!.type;
    const elementId = elementIds?.[index];
    if (
      elementId != null &&
      (type === "DrawGlyph" || type === "DrawStretchedGlyph" || type === "DrawText" || type === "DrawRotatedText")
    ) {
      if (!bboxIds.has(elementId)) deferred.push({ elementId, minX: x, minY: y, maxX: x2, maxY: y2 });
      continue;
    }
    bounds = growInk(bounds, x, y, x2, y2);
  }
  return { bounds, bboxIds, deferred };
}

function inkBounds(displayList: DisplayList): InkBounds | null {
  const summaries = displayList.retainedRenderLayers?.map((layer) => inkSummary(layer.displayList)) ?? [
    inkSummary(displayList),
  ];
  let bounds: InkBounds | null = null;
  for (const summary of summaries) {
    if (summary.bounds) {
      const { minX, minY, maxX, maxY } = summary.bounds;
      bounds = growInk(bounds, minX, minY, maxX, maxY);
    }
  }
  for (const summary of summaries) {
    for (const ink of summary.deferred) {
      if (contains(bounds, ink.minX, ink.minY, ink.maxX, ink.maxY)) continue;
      if (summaries.some((other) => other.bboxIds.has(ink.elementId))) continue;
      bounds = growInk(bounds, ink.minX, ink.minY, ink.maxX, ink.maxY);
    }
  }
  return bounds && Number.isFinite(bounds.minX + bounds.minY + bounds.maxX + bounds.maxY) ? bounds : null;
}

interface CachedPaperGeometry {
  commands: DisplayList["commands"];
  commandCount: number;
  elementIds: DisplayList["elementIds"];
  elementBboxes: DisplayList["elementBboxes"];
  width: number;
  height: number;
  geometry: HorizonPaperGeometry;
}

// Tiles, overlays, and scroll helpers all ask for the paper of the same
// display list. Store arrays are replaced (not mutated) once a frame is
// assembled, so identity validation keeps this from rescanning every command.
const paperGeometryCache = new WeakMap<DisplayList, CachedPaperGeometry>();

/** Size horizon paper around actual music ink rather than nominal engine height. */
export function computeHorizonPaperGeometry(displayList: DisplayList): HorizonPaperGeometry {
  const cached = paperGeometryCache.get(displayList);
  if (
    cached &&
    cached.commands === displayList.commands &&
    cached.commandCount === displayList.commands.length &&
    cached.elementIds === displayList.elementIds &&
    cached.elementBboxes === displayList.elementBboxes &&
    cached.width === displayList.width &&
    cached.height === displayList.height
  ) {
    return { ...cached.geometry };
  }
  const geometry = measureHorizonPaperGeometry(displayList);
  paperGeometryCache.set(displayList, {
    commands: displayList.commands,
    commandCount: displayList.commands.length,
    elementIds: displayList.elementIds,
    elementBboxes: displayList.elementBboxes,
    width: displayList.width,
    height: displayList.height,
    geometry,
  });
  return { ...geometry };
}

function measureHorizonPaperGeometry(displayList: DisplayList): HorizonPaperGeometry {
  const musicInk = inkBounds(displayList);
  if (!musicInk) {
    return {
      x: -HORIZON_PAPER_PADDING,
      y: -HORIZON_PAPER_PADDING,
      width: displayList.width + HORIZON_PAPER_PADDING * 2,
      height: displayList.height + HORIZON_PAPER_PADDING * 2,
      contentHeight: displayList.height,
    };
  }

  const { minX, minY, maxX, maxY } = musicInk;
  const horizontalPadding = Math.min(minX + HORIZON_PAPER_PADDING, displayList.width + HORIZON_PAPER_PADDING - maxX);
  const verticalPadding = Math.max(HORIZON_PAPER_PADDING, horizontalPadding);
  const y = minY - verticalPadding;
  const height = maxY - minY + verticalPadding * 2;
  const paperCenter = y + height / 2;
  return {
    x: -HORIZON_PAPER_PADDING,
    y,
    width: displayList.width + HORIZON_PAPER_PADDING * 2,
    height,
    contentHeight: paperCenter > 0 ? paperCenter * 2 : displayList.height,
  };
}

function detectRecipe(): PaperShadowRecipe {
  if (typeof document === "undefined") return LIGHT_RECIPE;
  const theme = document.documentElement.dataset.theme;
  return theme === "dark" || theme === "midnight" ? DARK_RECIPE : LIGHT_RECIPE;
}

/**
 * Paint a paper page rectangle at (x, y, w, h) with the canonical paper
 * shadow stack and fill. The fill can be a solid color string or a
 * CanvasPattern (e.g. the noise-textured paper pattern).
 */
export function paintPaperPage(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  paperFill: string | CanvasPattern,
): void {
  const recipe = detectRecipe();

  // Cast shadow layers — paint each as a shadowed fillRect whose footprint
  // is shrunk by |spread|. The fill color doesn't matter for the shadow
  // itself, but we use a neutral so any unblurred edge isn't visible
  // (the real page fill overdraws on top).
  for (const layer of recipe.cast) {
    const s = layer.spread; // typically <= 0
    const fx = x - s;
    const fy = y - s;
    const fw = w + s * 2;
    const fh = h + s * 2;
    if (fw <= 0 || fh <= 0) continue;
    ctx.save();
    ctx.shadowColor = layer.color;
    ctx.shadowBlur = layer.blur;
    ctx.shadowOffsetX = layer.offsetX;
    ctx.shadowOffsetY = layer.offsetY;
    // Fill with a transparent-ish color so the cast color reads cleanly.
    // Using paperFill here would tint the shadow; using black would
    // double-darken. A 1-alpha black on the shrunk footprint is enough
    // for the shadow API to emit pixels without leaving a visible rect.
    ctx.fillStyle = "#000";
    ctx.fillRect(fx, fy, fw, fh);
    ctx.restore();
  }

  // Real page fill — no shadow, overdraws the shadow-casting rects above.
  ctx.fillStyle = paperFill;
  ctx.fillRect(x, y, w, h);

  // Inset edge stroke (1px just inside the rect).
  ctx.save();
  ctx.strokeStyle = recipe.edgeStrokeColor;
  ctx.lineWidth = 1;
  ctx.strokeRect(x + 0.5, y + 0.5, w - 1, h - 1);
  ctx.restore();

  // Lit rim (top 1px highlight).
  ctx.save();
  ctx.fillStyle = recipe.rimColor;
  ctx.fillRect(x, y, w, 1);
  ctx.restore();
}
