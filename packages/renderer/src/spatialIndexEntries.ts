/**
 * Derive hit-test bounding boxes from a display list.
 *
 * Every rule here (same-staff merging, barline padding, command fallback) is
 * scoped to one element id, so a single id can be resolved without indexing
 * the whole frame.
 */

import type { DisplayList, ElementBBox as EngineElementBBox, RenderCommand } from "./wasmTypes";
import type { ElementBBox } from "./hitTest";
import { renderCommandBounds } from "./renderCommandBounds";

/** The published, never-mutated stores a lazy index reads from. */
export interface ElementBBoxSource {
  readonly elementBboxes: readonly EngineElementBBox[];
  readonly commands: readonly RenderCommand[];
  readonly elementIds: readonly (string | null)[] | undefined;
}

export interface ElementBBoxEntries {
  entries: ElementBBox[];
  /** Entries per id, in insertion order. */
  byId: Map<string, ElementBBox[]>;
  /**
   * Parallel to `entries`: the source index that created each entry. Engine
   * boxes use their `elementBboxes` index; tagged-command boxes use
   * `TAGGED_COMMAND_ORIGIN + commandIndex`. Strictly increasing.
   */
  origins: number[];
}

/** Offset separating tagged-command origins from engine-box origins. */
export const TAGGED_COMMAND_ORIGIN = 2 ** 40;

/**
 * Build entries from engine-provided element bounding boxes (precise, from
 * Rust layout), supplemented with command-derived boxes for tagged commands
 * the engine did not box (e.g. spanners, text annotations). With `onlyId`,
 * only that element's entries are produced.
 */
export function elementBBoxEntries(source: ElementBBoxSource, onlyId?: string): ElementBBoxEntries {
  const entries: ElementBBox[] = [];
  const seen = new Set<string>();
  // Index entries by elementId so the same-staff lookup below is O(1) per
  // bbox instead of a linear scan of `entries`. Without this the loop is
  // O(n²) and a large orchestral score (100k+ bboxes) stalls the thread for
  // tens of seconds. Each id maps to the (usually 1–2) entries already
  // pushed for that element across staves.
  const byId = new Map<string, ElementBBox[]>();
  const origins: number[] = [];
  const { elementBboxes } = source;

  for (let index = 0; index < elementBboxes.length; index++) {
    const eb = elementBboxes[index]!;
    if (onlyId !== undefined && eb.elementId !== onlyId) continue;
    // Find an existing entry with the same ID that's on the same staff
    // (close in Y). Entries far apart in Y are on different staves and
    // should remain separate (e.g. condensed + expansion staves).
    const bucket = byId.get(eb.elementId);
    const existing = bucket?.find((e) => Math.abs(e.y - eb.bbox.y) < 60);
    if (!existing) {
      seen.add(eb.elementId);
      const entry: ElementBBox = {
        id: eb.elementId,
        x: eb.bbox.x,
        y: eb.bbox.y,
        width: eb.bbox.width,
        height: eb.bbox.height,
      };
      entries.push(entry);
      origins.push(index);
      if (bucket) bucket.push(entry);
      else byId.set(eb.elementId, [entry]);
    } else {
      // Merge bboxes for the same element on the same staff (e.g. multi-measure spanners)
      mergeBBox(existing, eb.bbox.x, eb.bbox.y, eb.bbox.width, eb.bbox.height);
    }
  }

  padBarlines(entries);
  appendTaggedCommandBBoxes(source, entries, origins, byId, seen, onlyId);
  return { entries, byId, origins };
}

/**
 * Expand barline hitboxes:
 * 1. Horizontal padding — barlines are thin and hard to click.
 * 2. Vertical extension — each per-staff barline bbox extends to fill
 *    the gap between staves so clicking between staves still hits the
 *    barline. Each barline extends downward to the midpoint between its
 *    bottom edge and the next staff's barline top edge, and upward to
 *    the midpoint between its top and the previous staff's bottom.
 */
function padBarlines(entries: readonly ElementBBox[]): void {
  const BARLINE_H_PAD = 3;
  // Group by barline ID to find entries for the same barline across staves
  const barlineGroups = new Map<string, ElementBBox[]>();
  for (const entry of entries) {
    if (!entry.id.endsWith("/barline")) continue;
    const group = barlineGroups.get(entry.id) ?? [];
    group.push(entry);
    barlineGroups.set(entry.id, group);
  }
  for (const group of barlineGroups.values()) {
    // Sort by Y position (top staff first)
    group.sort((a, b) => a.y - b.y);
    for (let i = 0; i < group.length; i++) {
      const entry = group[i]!;
      // Horizontal padding
      (entry as { x: number }).x -= BARLINE_H_PAD;
      (entry as { width: number }).width += BARLINE_H_PAD * 2;
      // Vertical extension: extend to fill gaps between staves
      if (i > 0) {
        const prevBottom = group[i - 1]!.y + group[i - 1]!.height;
        const mid = (prevBottom + entry.y) / 2;
        const oldTop = entry.y;
        (entry as { y: number }).y = mid;
        (entry as { height: number }).height += oldTop - mid;
      }
      if (i < group.length - 1) {
        const nextTop = group[i + 1]!.y;
        const bottom = entry.y + entry.height;
        const mid = (bottom + nextTop) / 2;
        (entry as { height: number }).height = mid - entry.y;
      }
    }
  }
}

function appendTaggedCommandBBoxes(
  source: ElementBBoxSource,
  entries: ElementBBox[],
  origins: number[],
  byId: Map<string, ElementBBox[]>,
  engineBBoxIds: ReadonlySet<string>,
  onlyId: string | undefined,
): void {
  const { commands, elementIds } = source;
  if (!elementIds || elementIds.length === 0) return;
  if (onlyId !== undefined && engineBBoxIds.has(onlyId)) return;
  for (let index = 0; index < commands.length; index++) {
    const engineId = elementIds[index];
    if (!engineId || engineBBoxIds.has(engineId)) continue;
    if (onlyId !== undefined && engineId !== onlyId) continue;
    const command = commands[index];
    if (!command) continue;
    const bbox = commandBBox(command);
    if (!bbox) continue;

    const bucket = byId.get(engineId);
    const existing = bucket?.find((entry) => Math.abs(entry.y - bbox.y) < 60);
    if (existing) {
      mergeBBox(existing, bbox.x, bbox.y, bbox.width, bbox.height);
    } else {
      const entry = { id: engineId, ...bbox };
      entries.push(entry);
      origins.push(TAGGED_COMMAND_ORIGIN + index);
      if (bucket) bucket.push(entry);
      else byId.set(engineId, [entry]);
    }
  }
}

/**
 * Build from render commands with element IDs (fallback when no element_bboxes).
 * Approximates bboxes from command geometry.
 */
export function commandEntries(dl: DisplayList): ElementBBox[] {
  const entries: ElementBBox[] = [];
  const seen = new Set<string>();
  const hasElementIds = dl.elementIds && dl.elementIds.length > 0;
  // Map id → its entry so the merge branch is O(1), not a linear scan.
  // Keeps the whole pass O(n) for large scores.
  const byId = new Map<string, ElementBBox>();

  for (let i = 0; i < dl.commands.length; i++) {
    const cmd = dl.commands[i];
    if (!cmd) continue;
    const bbox = commandBBox(cmd);
    if (!bbox) continue;

    let id: string;
    if (hasElementIds) {
      const engineId = dl.elementIds![i];
      if (!engineId) continue;
      id = engineId;
    } else {
      id = `cmd/${i}`;
    }

    if (!seen.has(id)) {
      seen.add(id);
      const entry: ElementBBox = { id, ...bbox };
      entries.push(entry);
      byId.set(id, entry);
    } else {
      const existing = byId.get(id);
      if (existing) {
        mergeBBox(existing, bbox.x, bbox.y, bbox.width, bbox.height);
      }
    }
  }

  return entries;
}

/** Merge another bbox into an existing mutable entry. */
function mergeBBox(existing: ElementBBox, x: number, y: number, width: number, height: number): void {
  const minX = Math.min(existing.x, x);
  const minY = Math.min(existing.y, y);
  const maxX = Math.max(existing.x + existing.width, x + width);
  const maxY = Math.max(existing.y + existing.height, y + height);
  (existing as { x: number }).x = minX;
  (existing as { y: number }).y = minY;
  (existing as { width: number }).width = maxX - minX;
  (existing as { height: number }).height = maxY - minY;
}

/** Approximate bounding box for SpatialIndex command-based fallback. */
function commandBBox(cmd: RenderCommand): { x: number; y: number; width: number; height: number } | null {
  switch (cmd.type) {
    case "DrawGlyph": {
      const halfSize = (cmd.size * 1.3) / 4;
      return {
        x: cmd.x - halfSize * 0.1,
        y: cmd.y - halfSize,
        width: halfSize * 2,
        height: halfSize * 2,
      };
    }
    case "DrawEllipse":
      return {
        x: cmd.cx - cmd.rx,
        y: cmd.cy - cmd.ry,
        width: cmd.rx * 2,
        height: cmd.ry * 2,
      };
    case "DrawRotatedText": {
      const bounds = renderCommandBounds(cmd);
      return bounds ? { x: bounds.x, y: bounds.y, width: bounds.x2 - bounds.x, height: bounds.y2 - bounds.y } : null;
    }
    case "DrawText": {
      const approxWidth = cmd.text.length * cmd.size * 0.6;
      const height = cmd.size * 1.5;
      const x = cmd.x - (cmd.align === "center" ? approxWidth / 2 : cmd.align === "right" ? approxWidth : 0);
      const y =
        cmd.baseline === "top"
          ? cmd.y
          : cmd.y - (cmd.baseline === "middle" ? height / 2 : cmd.baseline === "bottom" ? height : cmd.size);
      return {
        x,
        y,
        width: approxWidth,
        height,
      };
    }
    case "DrawRect":
      return { x: cmd.x, y: cmd.y, width: cmd.w, height: cmd.h };
    case "DrawLine": {
      const lw = cmd.width || 1;
      return {
        x: Math.min(cmd.x1, cmd.x2) - lw / 2,
        y: Math.min(cmd.y1, cmd.y2) - lw / 2,
        width: Math.abs(cmd.x2 - cmd.x1) + lw,
        height: Math.abs(cmd.y2 - cmd.y1) + lw,
      };
    }
    case "DrawFilledBezier": {
      const minX = Math.min(cmd.x1, cmd.x2);
      const minY = Math.min(cmd.y1, cmd.y2, cmd.ocy1, cmd.ocy2);
      const maxX = Math.max(cmd.x1, cmd.x2);
      const maxY = Math.max(cmd.y1, cmd.y2, cmd.ocy1, cmd.ocy2);
      // Pad thin curves so the full rectangular region is clickable
      const pad = 4;
      return {
        x: minX,
        y: minY - pad,
        width: maxX - minX,
        height: Math.max(maxY - minY, 8) + pad * 2,
      };
    }
    default:
      return null;
  }
}
