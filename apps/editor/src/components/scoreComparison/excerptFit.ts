import { renderCommandBounds, type DisplayList } from "@viritura/renderer";
import type { FitRegion } from "../../viewport";

/** Smallest default zoom, as CSS px per staff space, at which notation stays readable. */
const READABLE_STAFF_SPACE_PX = 5;
/** Largest default zoom relative to life size, so a one-measure excerpt is not blown up. */
const MAX_FIT_LIFE_SIZE = 2;

/**
 * The framed music in an excerpt layout: the measures' horizontal span plus
 * left-side staff labels, and the vertical extent of the notation ink. Page
 * margins and empty page area are excluded.
 */
export function excerptRegion(lists: readonly (DisplayList | null)[], padding: number): FitRegion | undefined {
  let left = Infinity;
  let right = -Infinity;
  let staffTop = Infinity;
  for (const list of lists) {
    for (const bound of list?.measureBounds ?? []) {
      left = Math.min(left, bound.x);
      right = Math.max(right, bound.x + bound.width);
      staffTop = Math.min(staffTop, bound.y);
    }
  }
  if (!Number.isFinite(left)) return undefined;
  const systemLeft = left;
  let top = Infinity;
  let bottom = -Infinity;
  for (const list of lists) {
    for (const command of list?.commands ?? []) {
      const ink = renderCommandBounds(command);
      if (!ink) continue;
      if (command.type === "DrawText") {
        // Page headers (title, composer) sit wholly above the first staff and are not part of the excerpt.
        if (ink.y2 < staffTop) continue;
        // Staff labels sit left of the system; glyph boxes are too loose to set the horizontal span.
        if (ink.x < systemLeft) left = Math.min(left, ink.x);
      }
      top = Math.min(top, ink.y);
      bottom = Math.max(bottom, ink.y2);
    }
  }
  if (!Number.isFinite(top) || right <= left || bottom <= top) return undefined;
  return { left: left - padding, right: right + padding, top: top - padding, bottom: bottom + padding };
}

/** Default zoom limits for fitting an excerpt laid out at `spatium` layout px per staff space. */
export function excerptZoomLimits(spatium: number, lifeSizeZoom: number): { min: number; max: number } {
  const max = MAX_FIT_LIFE_SIZE * lifeSizeZoom;
  return { min: Math.min(max, READABLE_STAFF_SPACE_PX / spatium), max };
}
