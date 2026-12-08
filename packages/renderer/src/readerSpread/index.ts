import type { DisplayList } from "../wasmTypes";

/** Virtual leading slot: a cover opens alone on the right, followed by music pairs. */
export function readerSpreadOffset(dl: DisplayList): 0 | 1 {
  if (dl.readerCoverPage === "on") return 1;
  if (dl.readerCoverPage === "off") return 0;
  const pages = dl.pages;
  return pages &&
    pages.length > 1 &&
    pages[0]!.systemIndices.length === 0 &&
    pages.slice(1).some((page) => page.systemIndices.length > 0)
    ? 1
    : 0;
}

/** Shared by score painting, hit testing, and the playback cursor. */
export function readerSpreadPageX(index: number, width: number, offset: 0 | 1): number {
  const slot = index + offset;
  return Math.floor(slot / 2) * (width * 2 + 120) + (slot % 2) * width;
}
