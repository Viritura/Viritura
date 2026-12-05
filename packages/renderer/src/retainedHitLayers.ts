/**
 * Incremental hit-index parts for frames assembled from retained segments.
 *
 * A patch frame's flattened stores are the concatenation of its retained
 * layers (prefix, per-system segments, overlay), and reused segments keep
 * their identity and contents across frames. Every hit-box rule is scoped to
 * one element id (see `spatialIndexEntries.ts`), so an id drawn by a single
 * layer yields the same entries whether that layer is indexed alone or as part
 * of the whole frame. Each layer's x-sorted entries are therefore cached by
 * layer identity; only fresh or translated layers are rebuilt. Ids drawn by
 * several layers (e.g. a slur crossing a system break) are recomputed from
 * their raw boxes in frame order each time.
 *
 * Entries carry an insertion key equal to their position in a full rebuild
 * (engine boxes before tagged-command boxes, each in frame order), so queries
 * that compare (x, key) across parts reproduce the stable x-sort of a full
 * rebuild exactly.
 */

import type { DisplayList, ElementBBox as EngineElementBBox, RenderCommand } from "./wasmTypes";
import type { ElementBBox } from "./hitTest";
import { hasEraseRect } from "./inkMask";
import { elementBBoxEntries, TAGGED_COMMAND_ORIGIN } from "./spatialIndexEntries";

/** Immutable x-sorted entries shared by every index that contains them. */
export interface HitPartData {
  /** Sorted by x, then by insertion key. */
  readonly entries: readonly ElementBBox[];
  /** Insertion keys parallel to `entries` (relative to the part's base); absent means the position. */
  readonly keys: Float64Array | undefined;
  /** Vertical extent of every entry, used to skip parts that cannot contain a point. */
  readonly minY: number;
  readonly maxY: number;
  /** Entries per id in sorted order; built on first lookup. */
  byId?: Map<string, ElementBBox[]>;
}

/** A part placed in one frame: its keys are offset by the layer's frame ordinal. */
export interface HitPart {
  readonly data: HitPartData;
  readonly keyBase: number;
}

/** Layer-local source indices must stay below this to leave room for the ordinal. */
const ORDINAL_SCALE = 2 ** 24;
/** Ordinals must stay below this so the tagged-command offset dominates. */
const MAX_LAYERS = TAGGED_COMMAND_ORIGIN / ORDINAL_SCALE;

interface LayerHits {
  readonly commands: readonly RenderCommand[];
  readonly commandCount: number;
  readonly bboxes: readonly EngineElementBBox[] | undefined;
  readonly bboxCount: number;
  readonly elementIds: readonly (string | null)[] | undefined;
  readonly idCount: number;
  /** Every element id the layer draws or boxes. */
  readonly ids: ReadonlySet<string>;
  /** Entries for the layer as if none of its ids were shared. */
  readonly whole: HitPartData;
}

interface SharedLayerSplit {
  /** `whole` without the shared ids. */
  readonly local: HitPartData;
  /** Raw sources for the shared ids with their layer-local indices. */
  readonly bboxes: readonly { bbox: EngineElementBBox; index: number }[];
  readonly commands: readonly { command: RenderCommand; id: string; index: number }[];
}

const layerHitsCache = new WeakMap<DisplayList, LayerHits>();
const censusOf = new WeakMap<LayerHits, LayerCensus>();

/**
 * Build hit parts for a frame from its retained layers, or `null` when the
 * frame is not a plain concatenation of them (no layers, erase-reordered ink,
 * misaligned ids) and must be indexed in full.
 */
export function retainedLayerHitParts(dl: DisplayList): HitPart[] | null {
  const layers = dl.retainedRenderLayers;
  if (!layers || layers.length === 0 || layers.length >= MAX_LAYERS) return null;
  const hits: LayerHits[] = [];
  for (const layer of layers) {
    const layerHits = layerHitsFor(layer.displayList);
    if (!layerHits) return null;
    hits.push(layerHits);
  }
  if (new Set(hits).size !== hits.length) return null;

  let census: LayerCensus | undefined;
  for (const layerHits of hits) {
    census = censusOf.get(layerHits);
    if (census) break;
  }
  census ??= new LayerCensus();
  census.update(hits);
  for (const layerHits of hits) censusOf.set(layerHits, census);

  const parts: HitPart[] = [];
  const sharedBboxes: EngineElementBBox[] = [];
  const sharedBboxKeys: number[] = [];
  const sharedCommands: RenderCommand[] = [];
  const sharedIds: string[] = [];
  const sharedCommandKeys: number[] = [];
  for (let ordinal = 0; ordinal < hits.length; ordinal++) {
    const layerHits = hits[ordinal]!;
    const keyBase = ordinal * ORDINAL_SCALE;
    const split = census.split(layerHits);
    const data = split?.local ?? layerHits.whole;
    if (data.entries.length > 0) parts.push({ data, keyBase });
    if (!split) continue;
    for (const { bbox, index } of split.bboxes) {
      sharedBboxes.push(bbox);
      sharedBboxKeys.push(keyBase + index);
    }
    for (const { command, id, index } of split.commands) {
      sharedCommands.push(command);
      sharedIds.push(id);
      sharedCommandKeys.push(TAGGED_COMMAND_ORIGIN + keyBase + index);
    }
  }
  if (sharedBboxes.length > 0 || sharedCommands.length > 0) {
    const { entries, origins } = elementBBoxEntries({
      elementBboxes: sharedBboxes,
      commands: sharedCommands,
      elementIds: sharedIds,
    });
    const keys = origins.map((origin) =>
      origin < TAGGED_COMMAND_ORIGIN ? sharedBboxKeys[origin]! : sharedCommandKeys[origin - TAGGED_COMMAND_ORIGIN]!,
    );
    const data = sortedPartData(entries, keys);
    if (data.entries.length > 0) parts.push({ data, keyBase: 0 });
  }
  return parts;
}

function layerHitsFor(layer: DisplayList): LayerHits | null {
  const { commands, elementBboxes, elementIds } = layer;
  const cached = layerHitsCache.get(layer);
  if (
    cached &&
    cached.commands === commands &&
    cached.commandCount === commands.length &&
    cached.bboxes === elementBboxes &&
    cached.bboxCount === (elementBboxes?.length ?? 0) &&
    cached.elementIds === elementIds &&
    cached.idCount === (elementIds?.length ?? 0)
  ) {
    return cached;
  }
  const bboxCount = elementBboxes?.length ?? 0;
  const idCount = elementIds?.length ?? 0;
  // Flattening pads or truncates ids to the command count; a longer id list
  // would shift later layers' tags, and erase frames reorder flattened ink.
  if (idCount > commands.length || commands.length >= ORDINAL_SCALE || bboxCount >= ORDINAL_SCALE) return null;
  if (hasEraseRect(commands)) return null;

  const ids = new Set<string>();
  for (const eb of elementBboxes ?? []) ids.add(eb.elementId);
  for (let index = 0; index < idCount; index++) {
    const id = elementIds![index];
    if (id) ids.add(id);
  }
  const { entries, origins } = elementBBoxEntries({ elementBboxes: elementBboxes ?? [], commands, elementIds });
  const layerHits: LayerHits = {
    commands,
    commandCount: commands.length,
    bboxes: elementBboxes,
    bboxCount,
    elementIds,
    idCount,
    ids,
    whole: sortedPartData(entries, origins),
  };
  layerHitsCache.set(layer, layerHits);
  return layerHits;
}

/**
 * Sort entries by x with insertion-key tie-breaking. `keys` must be strictly
 * increasing in `entries` order, so this matches a stable sort by x.
 */
export function sortedPartData(entries: readonly ElementBBox[], keys: readonly number[] | undefined): HitPartData {
  const order = Array.from({ length: entries.length }, (_, index) => index);
  order.sort((a, b) => entries[a]!.x - entries[b]!.x || a - b);
  const sorted: ElementBBox[] = new Array(entries.length);
  const sortedKeys = keys ? new Float64Array(entries.length) : undefined;
  for (let index = 0; index < order.length; index++) {
    const source = order[index]!;
    sorted[index] = entries[source]!;
    if (sortedKeys) sortedKeys[index] = keys![source]!;
  }
  return withVerticalExtent(sorted, sortedKeys);
}

function withVerticalExtent(entries: readonly ElementBBox[], keys: Float64Array | undefined): HitPartData {
  let minY = Infinity;
  let maxY = -Infinity;
  for (const entry of entries) {
    if (entry.y < minY) minY = entry.y;
    if (entry.y + entry.height > maxY) maxY = entry.y + entry.height;
  }
  return { entries, keys, minY, maxY };
}

/** Entries per id in sorted order for one part. */
export function partEntriesById(data: HitPartData): Map<string, ElementBBox[]> {
  if (data.byId) return data.byId;
  const byId = new Map<string, ElementBBox[]>();
  for (const entry of data.entries) {
    const bucket = byId.get(entry.id);
    if (bucket) bucket.push(entry);
    else byId.set(entry.id, [entry]);
  }
  data.byId = byId;
  return byId;
}

/**
 * Tracks which ids are drawn by more than one layer of the current frame.
 * Updated by diffing layer identities, so a frame that replaces one system
 * only recounts that system's ids.
 */
class LayerCensus {
  private layers: readonly LayerHits[] = [];
  private readonly counts = new Map<string, number>();
  private readonly sharedOf = new Map<LayerHits, Set<string>>();
  private readonly splits = new Map<LayerHits, SharedLayerSplit>();

  update(next: readonly LayerHits[]): void {
    const nextSet = new Set(next);
    const previousSet = new Set(this.layers);
    const touched = new Set<string>();
    for (const layer of this.layers) {
      if (nextSet.has(layer)) continue;
      for (const id of layer.ids) {
        const count = this.counts.get(id)! - 1;
        if (count === 0) this.counts.delete(id);
        else this.counts.set(id, count);
        if (count >= 1) touched.add(id);
      }
      this.sharedOf.delete(layer);
      this.splits.delete(layer);
    }
    for (const layer of next) {
      if (previousSet.has(layer)) continue;
      for (const id of layer.ids) {
        const count = (this.counts.get(id) ?? 0) + 1;
        this.counts.set(id, count);
        if (count >= 2) touched.add(id);
      }
    }
    this.layers = next;
    for (const id of touched) {
      const shared = (this.counts.get(id) ?? 0) >= 2;
      for (const layer of next) {
        const set = this.sharedOf.get(layer);
        if (shared && layer.ids.has(id)) {
          if (set?.has(id)) continue;
          if (set) set.add(id);
          else this.sharedOf.set(layer, new Set([id]));
          this.splits.delete(layer);
        } else if (set?.delete(id)) {
          if (set.size === 0) this.sharedOf.delete(layer);
          this.splits.delete(layer);
        }
      }
    }
  }

  /** The layer's local part and shared sources, or `undefined` when nothing is shared. */
  split(layer: LayerHits): SharedLayerSplit | undefined {
    const shared = this.sharedOf.get(layer);
    if (!shared) return undefined;
    const cached = this.splits.get(layer);
    if (cached) return cached;
    const split = splitLayer(layer, shared);
    this.splits.set(layer, split);
    return split;
  }
}

function splitLayer(layer: LayerHits, shared: ReadonlySet<string>): SharedLayerSplit {
  const { entries, keys } = layer.whole;
  const localEntries: ElementBBox[] = [];
  const localKeys: number[] = [];
  for (let index = 0; index < entries.length; index++) {
    const entry = entries[index]!;
    if (shared.has(entry.id)) continue;
    localEntries.push(entry);
    localKeys.push(keys![index]!);
  }
  const bboxes: SharedLayerSplit["bboxes"][number][] = [];
  const layerBboxes = layer.bboxes ?? [];
  for (let index = 0; index < layerBboxes.length; index++) {
    const bbox = layerBboxes[index]!;
    if (shared.has(bbox.elementId)) bboxes.push({ bbox, index });
  }
  const commands: SharedLayerSplit["commands"][number][] = [];
  for (let index = 0; index < layer.idCount; index++) {
    const id = layer.elementIds![index];
    if (id && shared.has(id)) commands.push({ command: layer.commands[index]!, id, index });
  }
  return {
    local: withVerticalExtent(localEntries, Float64Array.from(localKeys)),
    bboxes,
    commands,
  };
}
