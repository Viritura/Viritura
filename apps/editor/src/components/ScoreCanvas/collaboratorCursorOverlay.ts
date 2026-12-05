/**
 * Paints remote collaborator cursors on the score canvas in engine
 * coordinates, using each peer's cyclic color and Bravura SMuFL glyph
 * badge so collaborators remain distinguishable without relying on color alone.
 */

import type { DisplayList, MeasureBounds } from "@viritura/renderer";

export interface RemoteCollaboratorCursor {
  readonly clientId: number;
  readonly color: string;
  readonly glyph: string;
  readonly label: string;
  readonly measureIndex: number;
  readonly partIndex: number;
  readonly staffIndex?: number;
}

export function findCursorMeasureBounds(
  measureBounds: readonly MeasureBounds[],
  cursor: Pick<RemoteCollaboratorCursor, "measureIndex" | "partIndex" | "staffIndex">,
): MeasureBounds | null {
  let partMatch: MeasureBounds | null = null;
  let measureFallback: MeasureBounds | null = null;

  for (const mb of measureBounds) {
    if (mb.index !== cursor.measureIndex) continue;
    if (!measureFallback) measureFallback = mb;

    const matchesPart =
      mb.partIndex === cursor.partIndex ||
      (mb.sourcePartIndices !== undefined && mb.sourcePartIndices.includes(cursor.partIndex));

    if (!matchesPart) continue;
    if (cursor.staffIndex !== undefined && mb.staffIndex === cursor.staffIndex) {
      return mb;
    }
    if (!partMatch) partMatch = mb;
  }

  return partMatch ?? measureFallback;
}

function drawRoundedPill(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  const radius = Math.min(r, h / 2, w / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.lineTo(x + w - radius, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + radius);
  ctx.lineTo(x + w, y + h - radius);
  ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h);
  ctx.lineTo(x + radius, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - radius);
  ctx.lineTo(x, y + radius);
  ctx.quadraticCurveTo(x, y, x + radius, y);
  ctx.closePath();
}

export function paintCollaboratorCursors(
  ctx: CanvasRenderingContext2D,
  displayList: DisplayList,
  cursors: readonly RemoteCollaboratorCursor[],
): void {
  const measureBounds = displayList.measureBounds;
  if (!measureBounds || measureBounds.length === 0 || cursors.length === 0) return;

  const stackCounts = new Map<string, number>();

  for (const cursor of cursors) {
    const mb = findCursorMeasureBounds(measureBounds, cursor);
    if (!mb) continue;

    const stackKey = `${mb.index}:${mb.staffIndex}`;
    const stackIndex = stackCounts.get(stackKey) ?? 0;
    stackCounts.set(stackKey, stackIndex + 1);

    const caretX = mb.x + Math.min(mb.prefixWidth, Math.max(0, mb.width - 4)) + stackIndex * 4;
    const caretTop = mb.y - 4;
    const caretHeight = mb.height + 8;

    ctx.save();

    // Subtle measure highlight
    ctx.fillStyle = cursor.color;
    ctx.globalAlpha = 0.08;
    ctx.fillRect(mb.x, mb.y, mb.width, mb.height);

    // Crisp vertical caret line
    ctx.globalAlpha = 0.92;
    ctx.fillRect(caretX, caretTop, 2, caretHeight);

    // Pill flag above the caret with Bravura glyph + name
    const pillHeight = 18;
    const padX = 6;
    const glyphWidth = 12;
    const gap = 4;
    ctx.font = "600 11px system-ui, -apple-system, sans-serif";
    const textWidth = ctx.measureText(cursor.label).width;
    const pillWidth = padX * 2 + glyphWidth + gap + textWidth;
    const pillX = caretX;
    const pillY = caretTop - pillHeight - 2 - stackIndex * (pillHeight + 2);

    ctx.globalAlpha = 0.95;
    ctx.fillStyle = cursor.color;
    drawRoundedPill(ctx, pillX, pillY, pillWidth, pillHeight, 4);
    ctx.fill();

    ctx.fillStyle = "#ffffff";
    ctx.textBaseline = "middle";
    ctx.font = "13px Bravura, serif";
    ctx.fillText(cursor.glyph, pillX + padX, pillY + pillHeight / 2 + 1);

    ctx.font = "600 11px system-ui, -apple-system, sans-serif";
    ctx.fillText(cursor.label, pillX + padX + glyphWidth + gap, pillY + pillHeight / 2);

    ctx.restore();
  }
}
