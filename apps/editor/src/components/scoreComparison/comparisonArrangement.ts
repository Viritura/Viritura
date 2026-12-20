export type Arrangement = "side" | "stacked";

/** Smallest fitted zoom, relative to life size, at which side-by-side excerpts stay readable. */
const READABLE_ZOOM = 1.5;

/**
 * Side by side when each half of `areaWidth` fits the excerpt at a readable
 * zoom; otherwise stacked, where both sides share the full width.
 */
export function preferredArrangement(areaWidth: number, contentWidth: number, lifeSizeZoom: number): Arrangement {
  if (areaWidth <= 0 || contentWidth <= 0) return "side";
  return areaWidth / 2 / contentWidth >= READABLE_ZOOM * lifeSizeZoom ? "side" : "stacked";
}
