/**
 * Paints remote collaborator cursors on the score canvas in engine
 * coordinates, using each peer's cyclic color and Bravura SMuFL glyph
 * badge so collaborators remain distinguishable without relying on color alone.
 */

import type { DisplayList, MeasureBounds } from "@viritura/renderer";
import type { CollaboratorSlot } from "@viritura/crdt";
import { computePagePlacements, placementCommandOffset } from "./viewportGeometry";

export interface RemoteCollaboratorCursor {
  readonly clientId: number;
  readonly slot: CollaboratorSlot;
  readonly label: string;
  readonly isAnonymous: boolean;
  readonly avatarUrl?: string | null;
  readonly measureIndex: number;
  readonly partIndex: number;
  readonly staffIndex?: number;
}

export interface ResolvedCursorAnchor {
  readonly cursor: RemoteCollaboratorCursor;
  readonly measureBounds: MeasureBounds;
  readonly caretX: number;
  readonly caretTop: number;
  readonly caretHeight: number;
  readonly stackIndex: number;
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

export function resolveCursorAnchors(
  displayList: DisplayList,
  cursors: readonly RemoteCollaboratorCursor[],
): ResolvedCursorAnchor[] {
  const measureBounds = displayList.measureBounds;
  if (!measureBounds || measureBounds.length === 0 || cursors.length === 0) return [];

  const stackCounts = new Map<string, number>();
  const anchors: ResolvedCursorAnchor[] = [];

  for (const cursor of cursors) {
    const mb = findCursorMeasureBounds(measureBounds, cursor);
    if (!mb) continue;

    const stackKey = `${mb.index}:${mb.staffIndex}`;
    const stackIndex = stackCounts.get(stackKey) ?? 0;
    stackCounts.set(stackKey, stackIndex + 1);

    const caretX = mb.x + Math.min(mb.prefixWidth, Math.max(0, mb.width - 4)) + stackIndex * 4;
    anchors.push({
      cursor,
      measureBounds: mb,
      caretX,
      caretTop: mb.y - 4,
      caretHeight: mb.height + 8,
      stackIndex,
    });
  }

  return anchors;
}

/**
 * Convert an engine-space cursor anchor into visual score coordinates for the
 * active view mode (accounting for multi-page stack gaps and spread layout).
 */
export function enginePointToVisual(
  engineX: number,
  engineY: number,
  displayList: DisplayList,
  viewMode: "page" | "spread" | "spread-h" | "horizon",
): { visualX: number; visualY: number } {
  const placements = computePagePlacements(displayList, viewMode);
  if (placements.length === 0) {
    return { visualX: engineX, visualY: engineY };
  }
  const page =
    placements.find((p) => engineY >= p.engineYOffset && engineY <= p.engineYOffset + p.height) ?? placements[0]!;
  const { dx, dy } = placementCommandOffset(page);
  return { visualX: engineX + dx, visualY: engineY + dy };
}

/**
 * Paints only the score-aligned measure highlight and vertical caret on the
 * canvas. The interactive icon-only / hover-expand name badge is rendered in
 * screen space by {@link CollaboratorCursorBadges} so it stays legible at any
 * zoom level.
 */
export function paintCollaboratorCursors(
  ctx: CanvasRenderingContext2D,
  displayList: DisplayList,
  cursors: readonly RemoteCollaboratorCursor[],
): void {
  const anchors = resolveCursorAnchors(displayList, cursors);
  if (anchors.length === 0) return;

  for (const { cursor, measureBounds: mb, caretX, caretTop, caretHeight } of anchors) {
    ctx.save();

    ctx.fillStyle = cursor.slot.color;
    ctx.globalAlpha = 0.08;
    ctx.fillRect(mb.x, mb.y, mb.width, mb.height);

    ctx.globalAlpha = 0.85;
    ctx.fillRect(caretX, caretTop, 2, caretHeight);

    ctx.restore();
  }
}
