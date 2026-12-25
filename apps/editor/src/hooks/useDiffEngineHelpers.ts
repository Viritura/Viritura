/**
 * Helpers for useDiffEngine — canvas painting, geometry, and JSON utilities.
 */
import { computeHorizonPaperGeometry, paintCommandsCulled, type DisplayList, GlyphAtlas } from "@viritura/renderer";
import type { DiffNode, MnxDocument } from "../diff/semanticDiff";
import { getMeasureStatusForSide, type MeasureDiffResult } from "../diff/measureDiff";
import type { MeasureBounds } from "../diff/measureBounds";
import type { NotationDiff } from "../diff/elementDiff";
import { paintNotationInk } from "../diff/notationInk";

export const ATLAS_FONT_SIZE = 48;
const FOCUS_BORDER = "rgba(25, 118, 210, 0.85)";
const FOCUS_MARKER_SIZE = 6;
/** Dash shared with editor measure selection, so a measure-level cue reads the same way. */
const MEASURE_OUTLINE_DASH = [6, 3];

const OVERLAY_COLORS: Record<string, string> = {
  "original-modified": "rgba(198, 40, 40, 0.18)",
  "original-removed": "rgba(198, 40, 40, 0.18)",
  "modified-modified": "rgba(46, 125, 50, 0.18)",
  "modified-added": "rgba(46, 125, 50, 0.18)",
};
const OVERLAY_COLORS_DIM: Record<string, string> = {
  "original-modified": "rgba(198, 40, 40, 0.06)",
  "original-removed": "rgba(198, 40, 40, 0.06)",
  "modified-modified": "rgba(46, 125, 50, 0.06)",
  "modified-added": "rgba(46, 125, 50, 0.06)",
};
const BORDER_COLORS: Record<string, string> = {
  "original-modified": "rgba(198, 40, 40, 0.4)",
  "original-removed": "rgba(198, 40, 40, 0.4)",
  "modified-modified": "rgba(46, 125, 50, 0.4)",
  "modified-added": "rgba(46, 125, 50, 0.4)",
};
const BORDER_COLORS_DIM: Record<string, string> = {
  "original-modified": "rgba(198, 40, 40, 0.12)",
  "original-removed": "rgba(198, 40, 40, 0.12)",
  "modified-modified": "rgba(46, 125, 50, 0.12)",
  "modified-added": "rgba(46, 125, 50, 0.12)",
};

export interface FocusRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export function repaintCanvas(
  canvas: HTMLCanvasElement,
  dl: DisplayList,
  scrollX: number,
  scrollY: number,
  zoom: number,
  glyphAtlas: GlyphAtlas | null,
  canvasBackground: string,
  paperFill: string,
): void {
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  const dpr = window.devicePixelRatio || 1;
  // Bake glyphs at the exact device scale this frame paints at, so atlas blits
  // are 1:1 with device pixels instead of being resampled (and aliased).
  glyphAtlas?.ensureDeviceScale(dpr * zoom);
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = canvasBackground;
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.setTransform(dpr * zoom, 0, 0, dpr * zoom, -scrollX * dpr * zoom, -scrollY * dpr * zoom);
  const paper = computeHorizonPaperGeometry(dl);
  ctx.fillStyle = paperFill;
  ctx.fillRect(paper.x, paper.y, paper.width, paper.height);

  // Cull off-screen commands so each frame only paints the visible slice of the
  // score, not the entire galley. A Review-mode full-score horizon can be
  // hundreds of measures wide and is painted twice (original + modified), so
  // iterating every command per frame dominated scroll cost. The visible rect
  // is in content (pre-zoom) coordinates; pad it so glyphs straddling the edge
  // aren't clipped. Mirrors the main canvas's direct-paint cull.
  const CULL_MARGIN = 64;
  const viewW = canvas.width / (dpr * zoom);
  const viewH = canvas.height / (dpr * zoom);
  const cullX1 = scrollX - CULL_MARGIN;
  const cullY1 = scrollY - CULL_MARGIN;
  const cullX2 = scrollX + viewW + CULL_MARGIN;
  const cullY2 = scrollY + viewH + CULL_MARGIN;
  paintCommandsCulled(ctx, dl.commands, glyphAtlas, cullX1, cullX2, cullY1, cullY2);
}

/**
 * Returns a copy of the raw MNX JSON string with `scores[*].useWritten`
 * set to the given flag. Presentation-only override used by Review's
 * concert/written pitch toggle — does not mutate the source document.
 */
export function applyUseWrittenOverride(json: string, useWritten: boolean): string {
  try {
    const parsed = JSON.parse(json) as { scores?: Array<{ useWritten?: boolean }> };
    if (Array.isArray(parsed.scores)) {
      for (const score of parsed.scores) {
        score.useWritten = useWritten;
      }
    }
    return JSON.stringify(parsed);
  } catch {
    return json;
  }
}

interface FindMeasureState {
  partIndex: number;
  measureIndex: number;
  inGlobalMeasures: boolean;
  inParts: boolean;
  inPartMeasures: boolean;
  currentPartIndex: number;
  currentMeasureIndex: number;
}

function processFindMeasureChar(
  ch: string,
  lineNo: number,
  state: FindMeasureState,
  bracketStack: string[],
): number | null {
  if (ch === "{" || ch === "[") {
    bracketStack.push(ch);
    if (
      state.inGlobalMeasures &&
      state.partIndex === -1 &&
      ch === "{" &&
      state.currentMeasureIndex < state.measureIndex
    ) {
      state.currentMeasureIndex++;
      if (state.currentMeasureIndex === state.measureIndex) return lineNo + 1;
    }
    if (
      state.inParts &&
      state.partIndex >= 0 &&
      !state.inPartMeasures &&
      ch === "{" &&
      state.currentPartIndex < state.partIndex
    ) {
      state.currentPartIndex++;
    }
    if (
      state.inPartMeasures &&
      state.currentPartIndex === state.partIndex &&
      ch === "{" &&
      state.currentMeasureIndex < state.measureIndex
    ) {
      state.currentMeasureIndex++;
      if (state.currentMeasureIndex === state.measureIndex) return lineNo + 1;
    }
  } else if (ch === "}" || ch === "]") {
    bracketStack.pop();
  }
  return null;
}

export function findMeasureLine(json: string, partIndex: number, measureIndex: number): number {
  if (measureIndex < 0) return 1;
  const lines = json.split("\n");
  const state: FindMeasureState = {
    partIndex,
    measureIndex,
    inGlobalMeasures: false,
    inParts: false,
    inPartMeasures: false,
    currentPartIndex: -1,
    currentMeasureIndex: -1,
  };
  const bracketStack: string[] = [];

  for (let i = 0; i < lines.length; i++) {
    const trimmed = lines[i]!.trim();
    const depth = bracketStack.length;
    if (partIndex === -1 && trimmed.includes('"measures"') && depth <= 2) {
      state.inGlobalMeasures = true;
      state.currentMeasureIndex = -1;
    } else if (partIndex >= 0 && trimmed.includes('"parts"')) {
      state.inParts = true;
      state.currentPartIndex = -1;
    }
    for (const ch of trimmed) {
      const hit = processFindMeasureChar(ch, i, state, bracketStack);
      if (hit !== null) return hit;
    }
    if (state.inParts && state.currentPartIndex === partIndex && trimmed.includes('"measures"')) {
      state.inPartMeasures = true;
      state.currentMeasureIndex = -1;
    }
  }
  return 1;
}

function nodePathForSide(node: DiffNode, side: "original" | "modified"): string | undefined {
  if (side === "original") {
    if (node.beforePath) return node.beforePath;
    return node.type === "added" ? undefined : node.path;
  }
  if (node.afterPath) return node.afterPath;
  return node.type === "removed" ? undefined : node.path;
}

function eventIdForNode(node: DiffNode, document: MnxDocument, side: "original" | "modified"): string | undefined {
  const path = nodePathForSide(node, side);
  const contentMatch = path?.match(
    /parts\[(\d+)\]\.measures\[(\d+)\]\.sequences\[(\d+)\]\.content\[(\d+)\](?:\.notes\[(\d+)\])?/,
  );
  if (!contentMatch) return undefined;
  const [, part, measure, sequence, eventIndex, noteIndex] = contentMatch;
  if (part == null || measure == null || sequence == null || eventIndex == null) return undefined;
  const hasDescendants = (node.children?.length ?? 0) > 0;
  const contributesDirectChange = (node.changeKinds?.length ?? 0) > 0;
  if (hasDescendants && noteIndex === undefined && !contributesDirectChange) return undefined;

  const event =
    document.parts?.[Number(part)]?.measures[Number(measure)]?.sequences?.[Number(sequence)]?.content[
      Number(eventIndex)
    ];
  const suffix = event?.id?.replaceAll("/", "_") ?? `e${eventIndex}`;
  const eventId = `p${part}/m${measure}/s${sequence}/${suffix}`;
  return noteIndex === undefined ? eventId : `${eventId}/n${noteIndex}`;
}

function collectEventIds(node: DiffNode, document: MnxDocument, side: "original" | "modified"): Set<string> {
  const ids = new Set<string>();
  const nodeEventId = eventIdForNode(node, document, side);
  if (nodeEventId) {
    ids.add(nodeEventId);
    if (/\/n\d+$/.test(nodeEventId)) ids.add(nodeEventId.replace(/\/n(\d+)$/, "/acc$1"));
  }
  if (node.children) {
    for (const child of node.children) {
      for (const id of collectEventIds(child, document, side)) ids.add(id);
    }
  }
  return ids;
}

function cmdPosition(cmd: DisplayList["commands"][number]): { x: number; y: number } | null {
  switch (cmd.type) {
    case "DrawGlyph":
    case "DrawText":
      return { x: cmd.x, y: cmd.y };
    case "DrawRect":
      return { x: cmd.x, y: cmd.y };
    case "DrawLine":
      return { x: Math.min(cmd.x1, cmd.x2), y: Math.min(cmd.y1, cmd.y2) };
    case "DrawCircle":
      return { x: cmd.cx, y: cmd.cy };
    case "DrawEllipse":
      return { x: cmd.cx, y: cmd.cy };
    default:
      return null;
  }
}

function cmdBounds(cmd: DisplayList["commands"][number]): FocusRect | null {
  switch (cmd.type) {
    case "DrawGlyph": {
      const ascent = cmd.size * 0.75;
      const descent = cmd.size * 0.25;
      return { x: cmd.x, y: cmd.y - ascent, w: cmd.size, h: ascent + descent };
    }
    case "DrawText": {
      const ascent = cmd.size * 0.75;
      const descent = cmd.size * 0.25;
      return { x: cmd.x, y: cmd.y - ascent, w: cmd.text.length * cmd.size * 0.6, h: ascent + descent };
    }
    case "DrawRect":
      return { x: cmd.x, y: cmd.y, w: cmd.w, h: cmd.h };
    case "DrawLine":
      return {
        x: Math.min(cmd.x1, cmd.x2),
        y: Math.min(cmd.y1, cmd.y2),
        w: Math.abs(cmd.x2 - cmd.x1) || 1,
        h: Math.abs(cmd.y2 - cmd.y1) || 1,
      };
    case "DrawCircle":
      return { x: cmd.cx - cmd.r, y: cmd.cy - cmd.r, w: cmd.r * 2, h: cmd.r * 2 };
    default:
      return null;
  }
}

interface BoundsAcc {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
  found: boolean;
}

function expandBoundsFromEventIds(eventIds: Set<string>, dl: DisplayList, acc: BoundsAcc): void {
  const ids = [...eventIds];
  for (const eb of dl.elementBboxes!) {
    if (!eb.elementId) continue;
    if (!ids.some((id) => eb.elementId === id || eb.elementId.startsWith(`${id}/`))) continue;
    acc.found = true;
    acc.minX = Math.min(acc.minX, eb.bbox.x);
    acc.minY = Math.min(acc.minY, eb.bbox.y);
    acc.maxX = Math.max(acc.maxX, eb.bbox.x + eb.bbox.width);
    acc.maxY = Math.max(acc.maxY, eb.bbox.y + eb.bbox.height);
  }
}

function collectGlyphsInRange(commands: DisplayList["commands"], xStart: number, xEnd: number) {
  const glyphs: Array<{ cmd: DisplayList["commands"][number]; sig: string }> = [];
  for (const cmd of commands) {
    if (cmd.type !== "DrawGlyph" && cmd.type !== "DrawText") continue;
    const pos = cmdPosition(cmd);
    if (!pos || pos.x < xStart || pos.x > xEnd) continue;
    const sig = cmd.type === "DrawGlyph" ? `glyph:${cmd.codepoint}` : `text:${(cmd as { text: string }).text}`;
    glyphs.push({ cmd, sig });
  }
  return glyphs;
}

function expandBoundsFromGlyphDiff(dl: DisplayList, otherDl: DisplayList, mb: MeasureBounds, acc: BoundsAcc): void {
  const thisGlyphs = collectGlyphsInRange(dl.commands, mb.xStart, mb.xEnd);
  const otherGlyphs = collectGlyphsInRange(otherDl.commands, mb.xStart - 50, mb.xEnd + 50);
  const otherSigs = new Map<string, number>();
  for (const g of otherGlyphs) otherSigs.set(g.sig, (otherSigs.get(g.sig) ?? 0) + 1);
  const thisSigCounts = new Map<string, number>();
  for (const g of thisGlyphs) thisSigCounts.set(g.sig, (thisSigCounts.get(g.sig) ?? 0) + 1);
  for (const g of thisGlyphs) {
    const thisCount = thisSigCounts.get(g.sig) ?? 0;
    const otherCount = otherSigs.get(g.sig) ?? 0;
    if (thisCount <= otherCount) continue;
    const bounds = cmdBounds(g.cmd);
    if (bounds) {
      acc.found = true;
      acc.minX = Math.min(acc.minX, bounds.x);
      acc.minY = Math.min(acc.minY, bounds.y);
      acc.maxX = Math.max(acc.maxX, bounds.x + bounds.w);
      acc.maxY = Math.max(acc.maxY, bounds.y + bounds.h);
    }
    thisSigCounts.set(g.sig, thisCount - 1);
  }
}

function computeMeasureRectForNode(
  node: DiffNode,
  dl: DisplayList,
  measureBounds: MeasureBounds[],
  document: MnxDocument,
  otherDl: DisplayList | null | undefined,
  side: "original" | "modified",
): { measureIdx: number; rect: FocusRect } | null {
  const nodePath = nodePathForSide(node, side);
  if (!nodePath) return null;
  const partsMatch = nodePath.match(/parts\[\d+\]\.measures\[(\d+)\]/);
  const globalMatch = nodePath.match(/global\.measures\[(\d+)\]/);
  const match = partsMatch ?? globalMatch;
  if (match?.[1] == null) return null;
  const measureIdx = Number(match[1]);

  const eventIds = collectEventIds(node, document, side);
  const acc: BoundsAcc = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity, found: false };

  if (eventIds.size > 0) expandBoundsFromEventIds(eventIds, dl, acc);

  if (!acc.found && eventIds.size === 0) {
    const mb = measureBounds.find((b) => b.measureIndex === measureIdx);
    if (mb && otherDl) expandBoundsFromGlyphDiff(dl, otherDl, mb, acc);
  }

  if (!acc.found) return null;
  const pad = 4;
  return {
    measureIdx,
    rect: { x: acc.minX - pad, y: acc.minY - pad, w: acc.maxX - acc.minX + pad * 2, h: acc.maxY - acc.minY + pad * 2 },
  };
}

export function computeDiffFocusRect(
  node: DiffNode | null,
  dl: DisplayList | null,
  measureBounds: MeasureBounds[],
  document: MnxDocument,
  otherDl: DisplayList | null,
  side: "original" | "modified",
): FocusRect | null {
  if (!node || !dl) return null;
  if ((node.type === "added" && side === "original") || (node.type === "removed" && side === "modified")) return null;
  return computeMeasureRectForNode(node, dl, measureBounds, document, otherDl, side)?.rect ?? null;
}

export function computeAllMeasureRects(
  diffTree: DiffNode | null,
  dl: DisplayList,
  measureBounds: MeasureBounds[],
  document: MnxDocument,
  otherDl?: DisplayList | null,
  side: "original" | "modified" = "modified",
): Map<number, FocusRect> {
  const rects = new Map<number, FocusRect>();
  if (!diffTree || !dl.elementBboxes || dl.elementBboxes.length === 0) return rects;

  function visitNode(node: DiffNode) {
    if (node.type === "unchanged") return;
    const result = computeMeasureRectForNode(node, dl, measureBounds, document, otherDl, side);
    if (result) {
      if (!rects.has(result.measureIdx)) rects.set(result.measureIdx, result.rect);
      return;
    }
    if (node.children) {
      for (const child of node.children) visitNode(child);
    }
  }
  visitNode(diffTree);
  return rects;
}

export function paintDiffOverlays(
  ctx: CanvasRenderingContext2D,
  bounds: MeasureBounds[],
  diff: MeasureDiffResult,
  side: "original" | "modified",
  focusedMeasure: number | null = null,
  notationDiff?: NotationDiff,
) {
  ctx.save();
  const haloed = new Set<number>();
  for (const mb of bounds) {
    if (notationDiff?.matched.has(mb.measureIndex) && !notationDiff.unmatched.has(mb.measureIndex)) continue;
    const status = getMeasureStatusForSide(diff, mb.measureIndex, side);
    if (status === "unchanged") continue;
    const isFocused = focusedMeasure === mb.measureIndex;
    const isDimmed = focusedMeasure !== null && !isFocused;
    const overlayKey = `${side}-${status}`;
    const fillColor = isDimmed ? OVERLAY_COLORS_DIM[overlayKey] : OVERLAY_COLORS[overlayKey];
    const borderColor = isDimmed ? BORDER_COLORS_DIM[overlayKey] : BORDER_COLORS[overlayKey];
    if (!fillColor) continue;

    const pad = 4;
    const x = mb.xStart - pad;
    const w = mb.xEnd - mb.xStart + pad * 2;
    const y = mb.yStart - pad;
    const h = mb.yEnd - mb.yStart + pad * 2;
    // Unresolved measures halo their own ink like a selection, with only a
    // dashed outline for orientation. A box fill remains for measures that
    // draw no tagged ink (for example an emptied measure).
    const fallback = notationDiff?.fallback.get(mb.measureIndex);
    if (fallback) {
      if (!haloed.has(mb.measureIndex)) paintNotationInk(ctx, fallback, side, isDimmed);
      haloed.add(mb.measureIndex);
      if (borderColor) {
        ctx.save();
        ctx.strokeStyle = borderColor;
        ctx.lineWidth = 1.5;
        ctx.setLineDash(MEASURE_OUTLINE_DASH);
        ctx.strokeRect(x, y, w, h);
        ctx.restore();
      }
      continue;
    }
    ctx.fillStyle = fillColor;
    ctx.fillRect(x, y, w, h);
    if (borderColor) {
      ctx.strokeStyle = borderColor;
      ctx.lineWidth = 1.5;
      ctx.strokeRect(x, y, w, h);
    }
  }
  ctx.restore();
}

/** Wash context-only measures toward the paper colour so the changed measures stand out. */
export function paintContextWash(ctx: CanvasRenderingContext2D, dl: DisplayList, measures: ReadonlySet<number>) {
  if (measures.size === 0) return;
  const spans = new Map<number, readonly [number, number]>();
  for (const bound of dl.measureBounds ?? []) {
    if (measures.has(bound.index) && !spans.has(bound.index)) spans.set(bound.index, [bound.x, bound.width]);
  }
  ctx.save();
  ctx.fillStyle = "rgba(255, 255, 255, 0.45)";
  for (const [x, width] of spans.values()) ctx.fillRect(x, 0, width, dl.height);
  ctx.restore();
}

export function paintFocusIndicator(ctx: CanvasRenderingContext2D, fr: FocusRect, side?: "original" | "modified") {
  const focusColor =
    side === "original" ? "rgba(198, 40, 40, 0.9)" : side === "modified" ? "rgba(46, 125, 50, 0.9)" : FOCUS_BORDER;
  ctx.strokeStyle = focusColor;
  ctx.lineWidth = 2.5;
  ctx.setLineDash([6, 4]);
  ctx.strokeRect(fr.x, fr.y, fr.w, fr.h);
  ctx.setLineDash([]);
  const cx = fr.x + fr.w / 2;
  ctx.fillStyle = focusColor;
  ctx.beginPath();
  ctx.moveTo(cx - FOCUS_MARKER_SIZE, fr.y);
  ctx.lineTo(cx + FOCUS_MARKER_SIZE, fr.y);
  ctx.lineTo(cx, fr.y + FOCUS_MARKER_SIZE);
  ctx.closePath();
  ctx.fill();
  ctx.beginPath();
  ctx.moveTo(cx - FOCUS_MARKER_SIZE, fr.y + fr.h);
  ctx.lineTo(cx + FOCUS_MARKER_SIZE, fr.y + fr.h);
  ctx.lineTo(cx, fr.y + fr.h - FOCUS_MARKER_SIZE);
  ctx.closePath();
  ctx.fill();
}
