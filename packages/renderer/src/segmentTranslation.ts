/**
 * Translated copies of retained patch-frame segments.
 *
 * A reused system that moves must not be shifted in place: the frame still on
 * screen shares its command objects, and identity-keyed caches (command
 * bounds, ink masks, tiles) describe that frame's geometry. The patch
 * reconstructor therefore publishes a translated copy.
 *
 * Copies are built as per-type object literals in the binary decoder's field
 * order rather than with object spread. Spread over the mixed command stream
 * is megamorphic and was most of the cost of shifting long Horizon systems;
 * literals keep each copy on its decoder hidden class. Segments only ever come
 * from `decodeBinaryDisplayList`, so the field sets are exactly the decoder's.
 */

import { translateCommandBounds } from "./renderCommandBounds";
import type { DisplayList, ElementBBox, MeasureBounds, RenderCommand, SlurGeometry } from "./wasm";

/**
 * Shift every coordinate-bearing field of a {@link RenderCommand} in place.
 * Mirrors `RenderCommand::translate_in_place` in
 * engine/viritura-engine/src/render/command.rs.
 */
export function translateCommandInPlace(cmd: RenderCommand, dx: number, dy: number): void {
  switch (cmd.type) {
    case "DrawEllipse":
    case "DrawCircle":
      cmd.cx += dx;
      cmd.cy += dy;
      break;
    case "DrawLine":
      cmd.x1 += dx;
      cmd.y1 += dy;
      cmd.x2 += dx;
      cmd.y2 += dy;
      break;
    case "DrawBezier":
      cmd.x1 += dx;
      cmd.y1 += dy;
      cmd.cx1 += dx;
      cmd.cy1 += dy;
      cmd.cx2 += dx;
      cmd.cy2 += dy;
      cmd.x2 += dx;
      cmd.y2 += dy;
      break;
    case "DrawQuadratic":
      cmd.x1 += dx;
      cmd.y1 += dy;
      cmd.cx += dx;
      cmd.cy += dy;
      cmd.x2 += dx;
      cmd.y2 += dy;
      break;
    case "DrawRect":
    case "EraseRect":
    case "DrawText":
    case "DrawRotatedText":
    case "DrawGlyph":
    case "DrawStretchedGlyph":
      cmd.x += dx;
      cmd.y += dy;
      break;
    case "DrawPolygon":
      for (const point of cmd.points) {
        point[0] += dx;
        point[1] += dy;
      }
      break;
    case "DrawFilledBezier":
      cmd.x1 += dx;
      cmd.y1 += dy;
      cmd.x2 += dx;
      cmd.y2 += dy;
      cmd.ocx1 += dx;
      cmd.ocy1 += dy;
      cmd.ocx2 += dx;
      cmd.ocy2 += dy;
      cmd.icx1 += dx;
      cmd.icy1 += dy;
      cmd.icx2 += dx;
      cmd.icy2 += dy;
      cmd.ix1 += dx;
      cmd.iy1 += dy;
      cmd.ix2 += dx;
      cmd.iy2 += dy;
      break;
    case "SetOpacity":
      break;
  }
}

/** A shifted copy of `c` with the decoder's fields, in the decoder's order. */
export function translatedCommand(c: RenderCommand, dx: number, dy: number): RenderCommand {
  switch (c.type) {
    case "DrawLine":
      return {
        type: c.type,
        x1: c.x1 + dx,
        y1: c.y1 + dy,
        x2: c.x2 + dx,
        y2: c.y2 + dy,
        width: c.width,
        color: c.color,
      };
    case "DrawGlyph":
      return {
        type: c.type,
        x: c.x + dx,
        y: c.y + dy,
        codepoint: c.codepoint,
        font: c.font,
        size: c.size,
        color: c.color,
        rotation: c.rotation,
      };
    case "DrawText":
      return {
        type: c.type,
        x: c.x + dx,
        y: c.y + dy,
        size: c.size,
        color: c.color,
        align: c.align,
        baseline: c.baseline,
        font: c.font,
        text: c.text,
      };
    case "DrawRotatedText":
      return {
        type: c.type,
        x: c.x + dx,
        y: c.y + dy,
        size: c.size,
        color: c.color,
        align: c.align,
        baseline: c.baseline,
        font: c.font,
        text: c.text,
        rotation: c.rotation,
      };
    case "DrawStretchedGlyph":
      return {
        type: c.type,
        x: c.x + dx,
        y: c.y + dy,
        codepoint: c.codepoint,
        font: c.font,
        size: c.size,
        color: c.color,
        scale_x: c.scale_x,
      };
    case "DrawRect":
      return { type: c.type, x: c.x + dx, y: c.y + dy, w: c.w, h: c.h, color: c.color };
    case "EraseRect":
      return { type: c.type, x: c.x + dx, y: c.y + dy, w: c.w, h: c.h };
    case "DrawCircle":
      return { type: c.type, cx: c.cx + dx, cy: c.cy + dy, r: c.r, color: c.color };
    case "DrawEllipse":
      return {
        type: c.type,
        cx: c.cx + dx,
        cy: c.cy + dy,
        rx: c.rx,
        ry: c.ry,
        angle: c.angle,
        filled: c.filled,
        color: c.color,
      };
    case "DrawBezier":
      return {
        type: c.type,
        x1: c.x1 + dx,
        y1: c.y1 + dy,
        cx1: c.cx1 + dx,
        cy1: c.cy1 + dy,
        cx2: c.cx2 + dx,
        cy2: c.cy2 + dy,
        x2: c.x2 + dx,
        y2: c.y2 + dy,
        width: c.width,
        color: c.color,
      };
    case "DrawQuadratic":
      return {
        type: c.type,
        x1: c.x1 + dx,
        y1: c.y1 + dy,
        cx: c.cx + dx,
        cy: c.cy + dy,
        x2: c.x2 + dx,
        y2: c.y2 + dy,
        width: c.width,
        color: c.color,
      };
    case "DrawFilledBezier":
      return {
        type: c.type,
        x1: c.x1 + dx,
        y1: c.y1 + dy,
        x2: c.x2 + dx,
        y2: c.y2 + dy,
        ocx1: c.ocx1 + dx,
        ocy1: c.ocy1 + dy,
        ocx2: c.ocx2 + dx,
        ocy2: c.ocy2 + dy,
        icx1: c.icx1 + dx,
        icy1: c.icy1 + dy,
        icx2: c.icx2 + dx,
        icy2: c.icy2 + dy,
        ix1: c.ix1 + dx,
        iy1: c.iy1 + dy,
        ix2: c.ix2 + dx,
        iy2: c.iy2 + dy,
        color: c.color,
        line_style: c.line_style,
      };
    case "DrawPolygon":
      return { type: c.type, points: c.points.map(([x, y]): [number, number] => [x + dx, y + dy]), color: c.color };
    case "SetOpacity":
      return { type: c.type, opacity: c.opacity };
  }
}

function translatedBbox(entry: ElementBBox, dx: number, dy: number): ElementBBox {
  const { bbox } = entry;
  return {
    elementId: entry.elementId,
    bbox: { x: bbox.x + dx, y: bbox.y + dy, width: bbox.width, height: bbox.height },
  };
}

function translatedSlur(g: SlurGeometry, dx: number, dy: number): SlurGeometry {
  return {
    ...g,
    p0x: g.p0x + dx,
    p0y: g.p0y + dy,
    p1x: g.p1x + dx,
    p1y: g.p1y + dy,
    p2x: g.p2x + dx,
    p2y: g.p2y + dy,
    p3x: g.p3x + dx,
    p3y: g.p3y + dy,
  };
}

function translatedMeasure(bound: MeasureBounds, dx: number, dy: number): MeasureBounds {
  const copy: MeasureBounds = {
    ...bound,
    x: bound.x + dx,
    y: bound.y + dy,
    beatAnchors: bound.beatAnchors.map(([beat, x]): [number, number] => [beat, x + dx]),
  };
  if (bound.clefChanges) copy.clefChanges = bound.clefChanges.map((change) => ({ ...change, x: change.x + dx }));
  return copy;
}

interface CachedTranslation {
  dx: number;
  dy: number;
  segment: DisplayList;
}

const translatedSegments = new WeakMap<DisplayList, CachedTranslation[]>();

const commandOrderKeys = new WeakMap<readonly RenderCommand[], object>();

/**
 * Shared by translated copies so index-keyed derivations survive a shift
 * without keeping the previous generations of command arrays alive.
 */
export function commandOrderKey(commands: readonly RenderCommand[]): object {
  let key = commandOrderKeys.get(commands);
  if (!key) {
    key = {};
    commandOrderKeys.set(commands, key);
  }
  return key;
}

/**
 * Copy `segment` shifted by (dx, dy). Element IDs, selection groups and other
 * geometry-free stores stay shared; they are never mutated after decode.
 */
export function translatedSegment(segment: DisplayList, dx: number, dy: number): DisplayList {
  const cached = translatedSegments.get(segment);
  const cachedIndex = cached?.findIndex((entry) => entry.dx === dx && entry.dy === dy) ?? -1;
  if (cachedIndex >= 0) {
    const [entry] = cached!.splice(cachedIndex, 1);
    cached!.unshift(entry!);
    return entry!.segment;
  }

  const source = segment.commands;
  const commands = new Array<RenderCommand>(source.length);
  for (let index = 0; index < source.length; index++) commands[index] = translatedCommand(source[index]!, dx, dy);
  const copy: DisplayList = {
    ...segment,
    commands,
    elementBboxes: segment.elementBboxes?.map((entry) => translatedBbox(entry, dx, dy)),
    slurGeometries: segment.slurGeometries?.map((geometry) => translatedSlur(geometry, dx, dy)),
    measureBounds: segment.measureBounds?.map((bound) => translatedMeasure(bound, dx, dy)),
  };
  translateCommandBounds(commands, dx, dy, source);
  commandOrderKeys.set(commands, commandOrderKey(source));
  const translations = cached ?? [];
  translations.unshift({ dx, dy, segment: copy });
  if (translations.length > 2) translations.pop();
  translatedSegments.set(segment, translations);
  return copy;
}
