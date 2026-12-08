import type { RenderCommand } from "./wasm";

export interface RenderBounds {
  x: number;
  y: number;
  x2: number;
  y2: number;
}

/** Conservative command bounds shared by direct-paint and retained-layer culling. */
export function renderCommandBounds(cmd: RenderCommand): RenderBounds | null {
  switch (cmd.type) {
    case "DrawEllipse":
      return { x: cmd.cx - cmd.rx, y: cmd.cy - cmd.ry, x2: cmd.cx + cmd.rx, y2: cmd.cy + cmd.ry };
    case "DrawLine":
      return {
        x: Math.min(cmd.x1, cmd.x2) - cmd.width,
        y: Math.min(cmd.y1, cmd.y2) - cmd.width,
        x2: Math.max(cmd.x1, cmd.x2) + cmd.width,
        y2: Math.max(cmd.y1, cmd.y2) + cmd.width,
      };
    case "DrawRect":
    case "EraseRect":
      return { x: cmd.x, y: cmd.y, x2: cmd.x + cmd.w, y2: cmd.y + cmd.h };
    case "DrawCircle":
      return { x: cmd.cx - cmd.r, y: cmd.cy - cmd.r, x2: cmd.cx + cmd.r, y2: cmd.cy + cmd.r };
    case "DrawGlyph":
      return { x: cmd.x - cmd.size, y: cmd.y - cmd.size, x2: cmd.x + cmd.size * 2, y2: cmd.y + cmd.size };
    case "DrawStretchedGlyph":
      // A stretched glyph is only ever narrowed, so the proportional box still
      // contains it; its height is the one dimension `size` speaks for.
      return { x: cmd.x - cmd.size, y: cmd.y - cmd.size, x2: cmd.x + cmd.size * 2, y2: cmd.y + cmd.size };
    case "DrawRotatedText": {
      const halfWidth = cmd.text.length * cmd.size * 0.5 + cmd.size * 0.25;
      const radius = Math.hypot(halfWidth, cmd.size * 1.3);
      return { x: cmd.x - radius, y: cmd.y - radius, x2: cmd.x + radius, y2: cmd.y + radius };
    }
    case "DrawText": {
      const charCount = cmd.text?.length ?? 1;
      const estimatedWidth = charCount * cmd.size * 0.6;
      const left =
        cmd.align === "right" ? cmd.x - estimatedWidth : cmd.align === "center" ? cmd.x - estimatedWidth / 2 : cmd.x;
      return { x: left, y: cmd.y - cmd.size, x2: left + estimatedWidth, y2: cmd.y + cmd.size * 0.3 };
    }
    case "DrawBezier":
      return {
        x: Math.min(cmd.x1, cmd.x2, cmd.cx1, cmd.cx2) - cmd.width,
        y: Math.min(cmd.y1, cmd.y2, cmd.cy1, cmd.cy2) - cmd.width,
        x2: Math.max(cmd.x1, cmd.x2, cmd.cx1, cmd.cx2) + cmd.width,
        y2: Math.max(cmd.y1, cmd.y2, cmd.cy1, cmd.cy2) + cmd.width,
      };
    case "DrawQuadratic":
      return {
        x: Math.min(cmd.x1, cmd.x2, cmd.cx) - cmd.width,
        y: Math.min(cmd.y1, cmd.y2, cmd.cy) - cmd.width,
        x2: Math.max(cmd.x1, cmd.x2, cmd.cx) + cmd.width,
        y2: Math.max(cmd.y1, cmd.y2, cmd.cy) + cmd.width,
      };
    case "DrawFilledBezier":
      return {
        x: Math.min(cmd.x1, cmd.x2, cmd.ocx1, cmd.ocx2, cmd.icx1, cmd.icx2),
        y: Math.min(cmd.y1, cmd.y2, cmd.ocy1, cmd.ocy2, cmd.icy1, cmd.icy2),
        x2: Math.max(cmd.x1, cmd.x2, cmd.ocx1, cmd.ocx2, cmd.icx1, cmd.icx2),
        y2: Math.max(cmd.y1, cmd.y2, cmd.ocy1, cmd.ocy2, cmd.icy1, cmd.icy2),
      };
    case "DrawPolygon": {
      if (cmd.points.length === 0) return null;
      let minX = Infinity;
      let minY = Infinity;
      let maxX = -Infinity;
      let maxY = -Infinity;
      for (const [px, py] of cmd.points) {
        minX = Math.min(minX, px);
        minY = Math.min(minY, py);
        maxX = Math.max(maxX, px);
        maxY = Math.max(maxY, py);
      }
      return { x: minX, y: minY, x2: maxX, y2: maxY };
    }
    case "SetOpacity":
      return null;
  }
}

const boundsTables = new WeakMap<readonly RenderCommand[], Float64Array>();
const boundsSources = new WeakMap<readonly RenderCommand[], readonly (readonly RenderCommand[])[]>();

/**
 * Declare that `commands` is the in-order concatenation of `sources` with
 * identical geometry (recoloring is allowed). Its bounds table is then copied
 * from the sources' cached tables instead of measuring every command again.
 */
export function composeCommandBounds(
  commands: readonly RenderCommand[],
  sources: readonly (readonly RenderCommand[])[],
): void {
  let length = 0;
  for (const source of sources) length += source.length;
  if (length !== commands.length) return;
  boundsSources.set(commands, sources);
}

function composedBoundsTable(commands: readonly RenderCommand[]): Float64Array | null {
  const sources = boundsSources.get(commands);
  if (!sources) return null;
  let length = 0;
  for (const source of sources) length += source.length;
  if (length !== commands.length) return null;
  const table = new Float64Array(commands.length * 4);
  let offset = 0;
  for (const source of sources) {
    table.set(commandBoundsTable(source), offset);
    offset += source.length * 4;
  }
  return table;
}

/**
 * Keep a cached table valid across in-place translation, and seed copies with
 * the source table, so shifted systems never remeasure their commands.
 */
export function translateCommandBounds(
  commands: readonly RenderCommand[],
  dx: number,
  dy: number,
  source: readonly RenderCommand[] = commands,
): void {
  const table = boundsTables.get(source);
  if (!table || table.length !== commands.length * 4 || source.length !== commands.length) {
    boundsTables.delete(commands);
    return;
  }
  const shifted = source === commands ? table : new Float64Array(table);
  for (let o = 0; o < shifted.length; o += 4) {
    shifted[o] = shifted[o]! + dx;
    shifted[o + 1] = shifted[o + 1]! + dy;
    shifted[o + 2] = shifted[o + 2]! + dx;
    shifted[o + 3] = shifted[o + 3]! + dy;
  }
  boundsTables.set(commands, shifted);
}

/**
 * Per-command bounds as `[x, y, x2, y2]` quads (NaN for position-less commands).
 * Published command arrays are replaced rather than mutated, so content bounds,
 * paper geometry and horizon bucketing of one frame share a single pass.
 */
export function commandBoundsTable(commands: readonly RenderCommand[]): Float64Array {
  const cached = boundsTables.get(commands);
  if (cached && cached.length === commands.length * 4) return cached;
  const composed = composedBoundsTable(commands);
  if (composed) {
    boundsTables.set(commands, composed);
    return composed;
  }
  const table = new Float64Array(commands.length * 4);
  for (let i = 0; i < commands.length; i++) {
    const bounds = renderCommandBounds(commands[i]!);
    const o = i * 4;
    if (!bounds) {
      table.fill(Number.NaN, o, o + 4);
      continue;
    }
    table[o] = bounds.x;
    table[o + 1] = bounds.y;
    table[o + 2] = bounds.x2;
    table[o + 3] = bounds.y2;
  }
  boundsTables.set(commands, table);
  return table;
}
