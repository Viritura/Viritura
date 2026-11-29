/**
 * Hit-testing and spatial index for mapping canvas coordinates to element IDs.
 *
 * SpatialIndex stores flat bounding-box entries sorted by x.
 */

import type { DisplayList } from "./wasm";
import { paintBeatRuler, type RulerTick } from "./beatRuler";
import { commandEntries, elementBBoxEntries, type ElementBBoxSource } from "./spatialIndexEntries";

// ── Element type classification ──────────────────────────────────────

/** Known element types derived from element ID patterns. */
export type ScoreElementType =
  | "clef"
  | "time"
  | "key"
  | "barline"
  | "event"
  | "slur"
  | "tie"
  | "trill"
  | "dynamics"
  | "hairpin"
  | "pedal"
  | "ottava"
  | "arpeggio"
  | "volta"
  | "note"
  | "accidental"
  | "lyric"
  | "unknown";

/**
 * Classify an element ID into a ScoreElementType.
 *
 * ID patterns (from Rust engine render_geometry.rs and spanner renderers):
 * - `p{part}/m{measure}/clef`       → clef
 * - `p{part}/m{measure}/time`       → time (synonym: `m{m}/time`)
 * - `p{part}/m{measure}/key`        → key
 * - `p{part}/m{measure}/barline`    → barline
 * - `p{part}/m{measure}/v{v}/e{e}`  → event (also `p{p}/m{m}/s{s}/{id}`)
 * - `p{part}/m{measure}/dyn{i}`     → dynamics
 * - `p{part}/m{measure}/hairpin{i}` → hairpin
 * - `p{part}/m{measure}/pedal{i}`   → pedal
 * - `p{part}/m{measure}/ottava{i}`  → ottava
 * - `p{part}/m{measure}/volta{i}`   → volta
 */
export function getElementType(id: string): ScoreElementType {
  if (id.startsWith("slur/")) return "slur";
  if (id.startsWith("tie/")) return "tie";
  if (id.startsWith("trill-line/")) return "trill";
  const last = id.slice(id.lastIndexOf("/") + 1);
  if (last === "clef") return "clef";
  if (last === "time") return "time";
  if (last === "key") return "key";
  if (last === "barline") return "barline";
  if (last.startsWith("dyn")) return "dynamics";
  if (last.startsWith("hairpin")) return "hairpin";
  if (last.startsWith("pedal")) return "pedal";
  if (last.startsWith("ottava")) return "ottava";
  if (last === "arp") return "arpeggio";
  if (last.startsWith("volta")) return "volta";
  if (/^n\d/.test(last)) return "note";
  if (/^acc\d/.test(last)) return "accidental";
  if (last.startsWith("lyric-")) return "lyric";
  // Events: v{voice}/e{idx}, s{seq}/{id}, or bare event IDs
  if (/^[ve]/.test(last) || id.includes("/s") || id.includes("/v")) return "event";
  return "unknown";
}

// ── ElementBBox (flat) ───────────────────────────────────────────────

/** A bounding box for a logical element in the display list. */
export interface ElementBBox {
  /** The element ID (e.g. "p0/m1/s0/ev-1"). */
  readonly id: string;
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

// ── SpatialIndex ─────────────────────────────────────────────────────

/**
 * Spatial index for hit-testing rendered score elements.
 *
 * Prefers precise element bounding boxes from the Rust layout engine when
 * available (clefs, time/key signatures, barlines, events, dynamics, and
 * spanners). Falls back to approximating bboxes from render commands.
 */
export class SpatialIndex {
  /** Entries sorted by x-coordinate; undefined until a lazy index is materialized. */
  private sortedEntries: ElementBBox[] | undefined;
  /** Deferred entry source for indices built from a display list. */
  private source: DeferredEntries | undefined;
  /** Per-id results resolved before materialization. */
  private deferredLookups: Map<string, ElementBBox[]> | undefined;

  /** Y coordinate of the most recent hit-test, used to disambiguate duplicate staves. */
  lastHitY = 0;

  private byId: Map<string, ElementBBox[]> | undefined;
  /** Construction-time id buckets in insertion order; sorted by x on first lookup. */
  private unsortedById: Map<string, ElementBBox[]> | undefined;

  constructor(entries: ElementBBox[], presorted?: typeof PRESORTED) {
    this.sortedEntries = presorted === PRESORTED ? entries : entries.slice().sort(byX);
  }

  private static deferred(source: DeferredEntries): SpatialIndex {
    const index = new SpatialIndex([], PRESORTED);
    index.sortedEntries = undefined;
    index.source = source;
    return index;
  }

  /** Build a spatial index from a DisplayList.
   *
   * Prefers engine-provided `elementBboxes` (precise, from Rust layout engine).
   * Falls back to approximating bboxes from render commands when bboxes are
   * not available (e.g. older engine versions or JSON-only output).
   *
   * Engine-bbox indices are materialized on first spatial query: repainting
   * an edit only needs the selected ids, which resolve without indexing the
   * whole frame. The display list's stores must not be mutated afterwards.
   */
  static fromDisplayList(dl: DisplayList): SpatialIndex {
    // Prefer engine-provided element bboxes (precise, computed by Rust layout)
    if (dl.elementBboxes && dl.elementBboxes.length > 0) {
      const source: ElementBBoxSource = {
        elementBboxes: dl.elementBboxes,
        commands: dl.commands,
        elementIds: dl.elementIds,
      };
      return SpatialIndex.deferred({
        build: () => {
          const { entries, byId } = elementBBoxEntries(source);
          return { entries, sorted: false, byId };
        },
        lookup: (id) => elementBBoxEntries(source, id).entries.sort(byX),
      });
    }
    return new SpatialIndex(commandEntries(dl));
  }

  /** Materialize a deferred index now, e.g. during idle time before the next click. */
  prepare(): void {
    void this.entries;
  }

  private get entries(): ElementBBox[] {
    if (this.sortedEntries) return this.sortedEntries;
    const { entries, sorted, byId } = this.source!.build();
    this.sortedEntries = sorted ? entries : entries.sort(byX);
    this.unsortedById = byId;
    this.source = undefined;
    this.deferredLookups = undefined;
    return this.sortedEntries;
  }

  /** Return the number of entries in the index. */
  get size(): number {
    return this.entries.length;
  }

  /** All entries (read-only). */
  get all(): readonly ElementBBox[] {
    return this.entries;
  }

  /**
   * Hit-test: find the element at the given point.
   * When multiple bboxes contain the point, returns the smallest (most specific)
   * element — e.g. an articulation inside an event's bbox.
   */
  hitTest(x: number, y: number): string | null {
    this.lastHitY = y;
    let bestId: string | null = null;
    let bestArea = Infinity;
    let bestCenterDistance = Infinity;

    for (const entry of this.entries) {
      if (entry.x > x + 1) break; // past the point, stop early
      if (x >= entry.x && x <= entry.x + entry.width && y >= entry.y && y <= entry.y + entry.height) {
        const area = entry.width * entry.height;
        const centerDistance = Math.hypot(x - (entry.x + entry.width / 2), y - (entry.y + entry.height / 2));
        if (area < bestArea || (area === bestArea && centerDistance < bestCenterDistance)) {
          bestArea = area;
          bestCenterDistance = centerDistance;
          bestId = entry.id;
        }
      }
    }
    return bestId;
  }

  /**
   * Find the nearest element to the given point within a tolerance radius.
   * Distance is measured to the element's bounding box rather than its center,
   * so tall events remain easy to target at either the notehead or stem.
   * Returns the element ID or null if nothing is within range.
   */
  findNearest(x: number, y: number, tolerance: number = 10): string | null {
    this.lastHitY = y;
    let bestId: string | null = null;
    let bestDist = Infinity;
    const toleranceSq = tolerance * tolerance;

    for (const entry of this.entries) {
      // Skip entries too far away in x
      if (entry.x - tolerance > x) break;
      if (entry.x + entry.width + tolerance < x) continue;

      const dx = Math.max(entry.x - x, 0, x - (entry.x + entry.width));
      const dy = Math.max(entry.y - y, 0, y - (entry.y + entry.height));
      const distSq = dx * dx + dy * dy;

      if (distSq <= toleranceSq && distSq < bestDist) {
        bestDist = distSq;
        bestId = entry.id;
      }
    }

    return bestId;
  }

  /**
   * Get the bounding box for an element by its ID.
   * Returns undefined if not found.
   * When multiple entries share the same ID (e.g. condensed + expansion staves),
   * returns the first match.
   */
  getBBox(id: string): ElementBBox | undefined {
    return this.bucket(id)?.[0];
  }

  /**
   * Get ALL bounding boxes for an element by its ID.
   * Returns multiple entries when the same element appears on different staves
   * (e.g. condensed staff + expansion staves).
   */
  getAllBBoxes(id: string): ElementBBox[] {
    return this.bucket(id)?.slice() ?? [];
  }

  private bucket(id: string): readonly ElementBBox[] | undefined {
    const source = this.source;
    if (source) {
      const lookups = (this.deferredLookups ??= new Map());
      const cached = lookups.get(id);
      if (cached) return cached;
      // Each deferred lookup scans the frame; large selections index it once.
      if (lookups.size < MAX_DEFERRED_LOOKUPS) {
        const found = source.lookup(id);
        lookups.set(id, found);
        return found;
      }
      this.prepare();
    }
    return this.entriesById().get(id);
  }

  // Selection overlays look up every selected id on each repaint; a linear
  // scan per id is O(selection × entries) on large scores.
  private entriesById(): Map<string, ElementBBox[]> {
    if (this.byId) return this.byId;
    const entries = this.entries;
    let byId = this.unsortedById;
    if (byId) {
      // Match the stable x-order of `entries` within each id.
      for (const bucket of byId.values()) if (bucket.length > 1) bucket.sort(byX);
      this.unsortedById = undefined;
    } else {
      byId = new Map<string, ElementBBox[]>();
      for (const entry of entries) {
        const bucket = byId.get(entry.id);
        if (bucket) bucket.push(entry);
        else byId.set(entry.id, [entry]);
      }
    }
    this.byId = byId;
    return byId;
  }

  /**
   * Index without the elements whose id matches `drop`. The predicate runs
   * once per distinct id. A deferred index stays deferred.
   */
  withoutIds(drop: (id: string) => boolean): SpatialIndex {
    const verdicts = new Map<string, boolean>();
    const dropped = (id: string): boolean => {
      let verdict = verdicts.get(id);
      if (verdict === undefined) {
        verdict = drop(id);
        verdicts.set(id, verdict);
      }
      return verdict;
    };
    if (this.source) {
      return SpatialIndex.deferred({
        build: () => {
          const kept = this.entries.filter((entry) => !dropped(entry.id));
          return { entries: kept, sorted: true };
        },
        lookup: (id) => (dropped(id) ? [] : (this.bucket(id)?.slice() ?? [])),
      });
    }
    const byId = this.entriesById();
    const droppedIds = new Set<string>();
    for (const id of byId.keys()) if (dropped(id)) droppedIds.add(id);
    if (droppedIds.size === 0) return this;
    const filtered = new SpatialIndex(
      this.entries.filter((entry) => !droppedIds.has(entry.id)),
      PRESORTED,
    );
    const keptById = new Map(byId);
    for (const id of droppedIds) keptById.delete(id);
    filtered.byId = keptById;
    return filtered;
  }
}

interface DeferredEntries {
  build(): { entries: ElementBBox[]; sorted: boolean; byId?: Map<string, ElementBBox[]> };
  lookup(id: string): ElementBBox[];
}

const PRESORTED: unique symbol = Symbol("presorted");
const MAX_DEFERRED_LOOKUPS = 16;

function byX(a: ElementBBox, b: ElementBBox): number {
  return a.x - b.x;
}

// Selection overlay helpers have moved to selectionOverlay.ts and hitboxDebug.ts.
// Re-exported here so existing imports
// from @viritura/renderer continue to resolve.
export { paintSelectionOverlay, paintMeasureSelectionOverlay } from "./selectionOverlay";
export { paintHitboxDebug, paintHitboxDebugLegend } from "./hitboxDebug";
import { classifyElement } from "./selectionOverlay";
import { curveCommandsFor, curveEndpoints } from "./selectionHighlight";

/** Which end of a spanner a drag handle represents. */
export type SpannerHandleEnd = "start" | "end";

/** Result of a spanner handle hit-test. */
export interface SpannerHandleHit {
  /** The element ID of the spanner (e.g. "p0/m0/hairpin0"). */
  elementId: string;
  /** Which handle was hit. */
  handle: SpannerHandleEnd;
  /** The current x position of the handle. */
  handleX: number;
  /** The y center of the spanner bbox. */
  handleY: number;
}

const HANDLE_HIT_RADIUS = 8; // px tolerance for clicking a handle

/**
 * Test if a point is near a spanner drag handle.
 * Only checks spanners in the selectedIds set.
 * Returns the handle hit info, or null if no handle was clicked.
 *
 * When `displayList` is supplied, curved spanners are tested against the tips
 * of their painted curve rather than the corners of their hit box — the same
 * points the selection overlay draws anchors on, so the grab target and the
 * affordance agree.
 */
export function hitTestSpannerHandle(
  spatialIndex: SpatialIndex,
  selectedIds: ReadonlySet<string>,
  scoreX: number,
  scoreY: number,
  displayList?: DisplayList,
  displayListVersion?: number,
): SpannerHandleHit | null {
  for (const id of selectedIds) {
    if (classifyElement(id) !== "spanner") continue;
    if (id.startsWith("tie/")) continue;

    const anchors = /^m\d+\/volta$/.test(id)
      ? endingHandleAnchors(spatialIndex.getAllBBoxes(id))
      : (curveHandleAnchors(id, displayList, displayListVersion) ?? bboxHandleAnchors(id, spatialIndex));
    if (!anchors) continue;

    for (const anchor of anchors) {
      if (id.startsWith("trill-line/") && anchor.handle === "start") continue;
      const dx = scoreX - anchor.handleX;
      const dy = scoreY - anchor.handleY;
      if (dx * dx + dy * dy <= HANDLE_HIT_RADIUS * HANDLE_HIT_RADIUS) {
        return { elementId: id, ...anchor };
      }
    }
  }
  return null;
}

type HandleAnchor = { handle: SpannerHandleEnd; handleX: number; handleY: number };

export function endingHandleAnchors(bboxes: readonly ElementBBox[]): HandleAnchor[] {
  const ordered = [...bboxes].sort((a, b) => a.y - b.y || a.x - b.x);
  const first = ordered[0];
  const last = ordered.at(-1);
  if (!first || !last) return [];
  return [
    { handle: "start", handleX: first.x, handleY: first.y + first.height * 0.5 },
    { handle: "end", handleX: last.x + last.width, handleY: last.y + last.height * 0.5 },
  ];
}

function curveHandleAnchors(
  id: string,
  displayList: DisplayList | undefined,
  version: number | undefined,
): HandleAnchor[] | null {
  if (!displayList) return null;
  const curves = curveCommandsFor(displayList, id, version);
  if (!curves || curves.length === 0) return null;
  const ends = curveEndpoints(curves);
  if (!ends) return null;
  return [
    { handle: "start", handleX: ends.startX, handleY: ends.startY },
    { handle: "end", handleX: ends.endX, handleY: ends.endY },
  ];
}

function bboxHandleAnchors(id: string, spatialIndex: SpatialIndex): HandleAnchor[] | null {
  const bbox = spatialIndex.getBBox(id);
  if (!bbox) return null;
  const cy = bbox.y + bbox.height * 0.5;
  return [
    { handle: "start", handleX: bbox.x, handleY: cy },
    { handle: "end", handleX: bbox.x + bbox.width, handleY: cy },
  ];
}

/** A snap point for the spanner drag ruler. */
export interface DragSnapPoint {
  x: number;
  beat: number;
  measureIndex: number;
  /** True if this is the snap point closest to the current drag position. */
  active?: boolean;
}

/**
 * Paint a drag preview line for a spanner handle being dragged,
 * including a ruler of snap points.
 */
export function paintSpannerDragPreview(
  ctx: CanvasRenderingContext2D,
  bbox: { x: number; y: number; width: number; height: number },
  handle: SpannerHandleEnd,
  dragX: number,
  snapPoints?: DragSnapPoint[],
): void {
  ctx.save();
  const cy = bbox.y + bbox.height * 0.5;
  const fixedX = handle === "start" ? bbox.x + bbox.width : bbox.x;

  // Draw snap ruler using the shared beat ruler painter
  if (snapPoints && snapPoints.length > 0) {
    // Use a fixed spatium of 12px (standard staff space) so ticks match
    // the note input ruler proportions regardless of spanner bbox height
    const spatium = 12;
    const rulerY = bbox.y - 4;

    // Convert snap points to RulerTick format
    const ticks: RulerTick[] = snapPoints.map((sp) => ({
      x: sp.x,
      beat: sp.beat,
      isEventOnset: true, // default snap points are event positions
      active: sp.active ?? false,
    }));

    paintBeatRuler(ctx, ticks, {
      rulerY,
      spatium,
      activeColor: "rgba(25, 118, 210, 1)",
      inactiveColor: "rgba(100, 100, 100, 1)",
    });
  }

  // Draw the preview dashed line from fixed end to drag position
  ctx.setLineDash([3, 3]);
  ctx.strokeStyle = "#1976D2CC";
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(Math.min(fixedX, dragX), cy);
  ctx.lineTo(Math.max(fixedX, dragX), cy);
  ctx.stroke();
  ctx.setLineDash([]);

  // Draw circle at drag position (snaps to nearest point)
  const snapX = snapPoints?.find((sp) => sp.active)?.x ?? dragX;
  ctx.fillStyle = "#1976D2";
  ctx.strokeStyle = "#ffffff";
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.arc(snapX, cy, 5, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  ctx.restore();
}
