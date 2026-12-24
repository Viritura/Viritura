import type { CSSProperties } from "react";

const VIEWPORT_MARGIN = 4;

export interface SubmenuPlacement {
  readonly side: "right" | "left";
  readonly top: number;
}

export const DEFAULT_PLACEMENT: SubmenuPlacement = { side: "right", top: 0 };

export function submenuStyle({ side, top }: SubmenuPlacement): CSSProperties {
  return { position: "absolute", top, ...(side === "right" ? { left: "100%" } : { right: "100%" }) };
}

/**
 * Open beside the parent item on whichever side fits, preferring the right,
 * and shift up when the submenu would run past the bottom of the viewport.
 */
export function placeSubmenu(
  item: Pick<DOMRect, "left" | "right" | "top">,
  menu: { readonly width: number; readonly height: number },
  viewport: { readonly width: number; readonly height: number },
): SubmenuPlacement {
  const rightSpace = viewport.width - VIEWPORT_MARGIN - item.right;
  const leftSpace = item.left - VIEWPORT_MARGIN;
  const side = menu.width <= rightSpace || rightSpace >= leftSpace ? "right" : "left";
  const overflow = item.top + menu.height - (viewport.height - VIEWPORT_MARGIN);
  const top = overflow > 0 ? -Math.min(overflow, Math.max(0, item.top - VIEWPORT_MARGIN)) : 0;
  return { side, top };
}
