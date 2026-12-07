/**
 * Per-layer command scan behind the sticky clef, key and label rail.
 *
 * The rail needs every clef glyph, serif label and engraved key accidental in
 * the frame. Scanning the whole flattened display list on every edit costs
 * time proportional to the score, so each retained patch-frame layer keeps
 * the command indices it contributes. A local edit then scans only its fresh
 * systems, and a shifted copy reuses its source's indices (translation keeps
 * order, types and element IDs). Frames without plain layers are scanned
 * whole, as one layer.
 */

import { hasEraseRect } from "./inkMask";
import { translationSourceOf } from "./segmentTranslation";
import type { DisplayList, DrawGlyph, RenderCommand } from "./wasm";

const FLAT = 0xe260;
export const NATURAL = 0xe261;
export const SHARP = 0xe262;
const KEY_ELEMENT_ID = /^p\d+\/m(\d+)\/key$/;
// SMuFL clefs occupy U+E050–U+E07F.
const CLEF_RANGE_MIN = 0xe050;
const CLEF_RANGE_MAX = 0xe07f;

function isClefCodepoint(cp: number): boolean {
  return cp >= CLEF_RANGE_MIN && cp <= CLEF_RANGE_MAX;
}

function isKeyAccidental(codepoint: number): boolean {
  return codepoint === FLAT || codepoint === NATURAL || codepoint === SHARP;
}

interface LayerKeyRun {
  elementId: string;
  measureIndex: number;
  indices: number[];
}

interface LayerScan {
  clefs: number[];
  labels: number[];
  keyRuns: LayerKeyRun[];
  /** The last command continues the last key run into the next layer. */
  openTail: boolean;
}

interface CachedScan {
  elementIds: DisplayList["elementIds"];
  length: number;
  scan: LayerScan;
}

/** A contiguous run of one key signature's accidentals, in command order. */
export interface KeyRun {
  elementId: string;
  measureIndex: number;
  glyphs: DrawGlyph[];
}

/** Commands the sticky rail draws from, in flattened command order. */
export interface StickySources {
  clefs: { command: DrawGlyph; elementId: string | null }[];
  labels: Extract<RenderCommand, { type: "DrawText" }>[];
  keyRuns: Map<string, KeyRun[]>;
}

const scans = new WeakMap<readonly RenderCommand[], CachedScan>();

/** Commands examined by layer scans; lets tests assert that work is bounded. */
export const stickyScanStats = { commands: 0 };

function scanLayer(layer: DisplayList): LayerScan {
  const { commands, elementIds } = layer;
  const scan: LayerScan = { clefs: [], labels: [], keyRuns: [], openTail: false };
  let current: LayerKeyRun | undefined;
  stickyScanStats.commands += commands.length;
  for (let index = 0; index < commands.length; index++) {
    const command = commands[index]!;
    if (command.type === "DrawText") {
      if (command.font === "serif") scan.labels.push(index);
      current = undefined;
      continue;
    }
    if (command.type !== "DrawGlyph") {
      current = undefined;
      continue;
    }
    if (isClefCodepoint(command.codepoint)) scan.clefs.push(index);
    // Cheap command checks first: the element ID regex dominated this scan.
    const match = isKeyAccidental(command.codepoint) ? elementIds?.[index]?.match(KEY_ELEMENT_ID) : null;
    if (!match) {
      current = undefined;
      continue;
    }
    const elementId = match.input!;
    const previous = current?.indices.at(-1);
    if (
      !current ||
      current.elementId !== elementId ||
      (previous !== undefined && command.x <= glyphX(layer, previous))
    ) {
      current = { elementId, measureIndex: Number(match[1]), indices: [] };
      scan.keyRuns.push(current);
    }
    current.indices.push(index);
  }
  scan.openTail = current !== undefined && commands.length > 0 && current.indices.at(-1) === commands.length - 1;
  return scan;
}

function glyphX(layer: DisplayList, index: number): number {
  return (layer.commands[index] as DrawGlyph).x;
}

function cachedScan(commands: readonly RenderCommand[], layer: DisplayList): LayerScan | undefined {
  const cached = scans.get(commands);
  return cached && cached.elementIds === layer.elementIds && cached.length === layer.commands.length
    ? cached.scan
    : undefined;
}

function layerScan(layer: DisplayList): LayerScan {
  let scan = cachedScan(layer.commands, layer);
  if (!scan) {
    const source = translationSourceOf(layer.commands);
    scan = (source && cachedScan(source, layer)) || scanLayer(layer);
    scans.set(layer.commands, { elementIds: layer.elementIds, length: layer.commands.length, scan });
  }
  return scan;
}

/**
 * The frame's retained layers when the flattened list is their plain
 * concatenation (knockouts may reorder ink across layers), else the frame.
 */
function stickyLayers(displayList: DisplayList): readonly DisplayList[] {
  const layers = displayList.retainedRenderLayers;
  if (!layers?.length || layers.some((layer) => hasEraseRect(layer.displayList.commands))) return [displayList];
  let length = 0;
  for (const layer of layers) length += layer.displayList.commands.length;
  return length === displayList.commands.length ? layers.map((layer) => layer.displayList) : [displayList];
}

/** Collect the sticky rail's source commands, rescanning only unseen layers. */
export function stickySources(displayList: DisplayList): StickySources {
  const sources: StickySources = { clefs: [], labels: [], keyRuns: new Map() };
  let open: KeyRun | undefined;
  for (const layer of stickyLayers(displayList)) {
    if (layer.commands.length === 0) continue;
    const scan = layerScan(layer);
    const commands = layer.commands;
    for (const index of scan.clefs) {
      sources.clefs.push({ command: commands[index] as DrawGlyph, elementId: layer.elementIds?.[index] ?? null });
    }
    for (const index of scan.labels) sources.labels.push(commands[index] as StickySources["labels"][number]);
    for (let runIndex = 0; runIndex < scan.keyRuns.length; runIndex++) {
      const run = scan.keyRuns[runIndex]!;
      const glyphs = run.indices.map((index) => commands[index] as DrawGlyph);
      // A run that starts the layer continues the previous layer's open run
      // exactly as it would in a scan of the flattened list.
      const continues =
        runIndex === 0 &&
        run.indices[0] === 0 &&
        open?.elementId === run.elementId &&
        glyphs[0]!.x > open.glyphs.at(-1)!.x;
      if (continues) {
        open!.glyphs.push(...glyphs);
        continue;
      }
      const keyRun: KeyRun = { elementId: run.elementId, measureIndex: run.measureIndex, glyphs };
      const entries = sources.keyRuns.get(run.elementId);
      if (entries) entries.push(keyRun);
      else sources.keyRuns.set(run.elementId, [keyRun]);
      open = keyRun;
    }
    if (!scan.openTail) open = undefined;
  }
  return sources;
}
