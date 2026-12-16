import type { CSSProperties, PointerEvent } from "react";
import { WORKSPACE_STATUS_ID, type DockTarget } from "./dockOrder";
import { restingRect } from "./dockMotion";

const SIDES = ["left", "right", "bottom"] as const;
const TARGET_SIZE = 80;
const GAP_TOLERANCE = 6;

export interface DockDrop {
  target: DockTarget;
  marker?: CSSProperties;
}

interface DockRect {
  id: string | undefined;
  side: DockTarget["side"] | undefined;
  rect: DOMRect;
}

function hit(rect: DOMRect, x: number, y: number, tolerance = 0): boolean {
  return (
    rect.width > 0 &&
    rect.height > 0 &&
    x >= rect.left - tolerance &&
    x <= rect.right + tolerance &&
    y >= rect.top - tolerance &&
    y <= rect.bottom + tolerance
  );
}

export function findDockDrop({ clientX: x, clientY: y, currentTarget }: PointerEvent, moving: string): DockDrop | null {
  const shell = currentTarget.closest("[data-workspace-shell]");
  const bounds = shell?.getBoundingClientRect();
  if (!shell || !bounds || !hit(bounds, x, y)) return null;

  const items = Array.from(shell.querySelectorAll<HTMLElement>("[data-dock-item]"), (element) => ({
    id: element.dataset.dockItem,
    side: SIDES.find((side) => side === element.dataset.side),
    rect: restingRect(element),
  }));
  const item = items.find(({ rect }) => hit(rect, x, y)) ?? items.find(({ rect }) => hit(rect, x, y, GAP_TOLERANCE));
  if (!item?.side || !item.id) return edgeDrop(bounds, x, y, items, moving);
  if (item.id === moving) return null;

  const { side, id, rect } = item;
  if (side === "bottom" && id === WORKSPACE_STATUS_ID) {
    if (moving === WORKSPACE_STATUS_ID) return null;
    const column = items.find(
      (entry) =>
        entry.side === "bottom" &&
        entry.id !== id &&
        x >= entry.rect.left &&
        x <= entry.rect.right &&
        entry.rect.width > 0,
    );
    return column?.id ? columnDrop(bounds, column.rect, column.id, x) : { target: { side } };
  }
  if (side === "bottom") {
    if (moving !== WORKSPACE_STATUS_ID) return columnDrop(bounds, rect, id, x);
    const after = y < rect.top + rect.height / 2;
    return {
      target: { side, anchor: { id, after } },
      marker: { top: (after ? rect.top : rect.bottom) - bounds.top, left: 8, right: 8, height: 4 },
    };
  }
  const towardRight = x >= rect.left + rect.width / 2;
  return {
    target: { side, anchor: { id, after: side === "left" ? towardRight : !towardRight } },
    marker: verticalMarker(bounds, rect, towardRight),
  };
}

function edgeDrop(bounds: DOMRect, x: number, y: number, items: DockRect[], moving: string): DockDrop | null {
  const distances = [x - bounds.left, bounds.right - x, bounds.bottom - y];
  const nearest = Math.min(...distances);
  const side = SIDES[distances.indexOf(nearest)];
  if (nearest > TARGET_SIZE || !side) return null;
  if (side === "bottom") return { target: { side } };
  const outermost = items
    .filter((item) => item.side === side && item.rect.width > 0)
    .sort((a, b) => (side === "left" ? a.rect.left - b.rect.left : b.rect.right - a.rect.right))[0];
  if (outermost?.id === moving) return null;
  return outermost?.id
    ? {
        target: { side, anchor: { id: outermost.id, after: false } },
        marker: verticalMarker(bounds, outermost.rect, side === "right"),
      }
    : { target: { side } };
}

function columnDrop(bounds: DOMRect, rect: DOMRect, id: string, x: number): DockDrop {
  const after = x >= rect.left + rect.width / 2;
  return {
    target: { side: "bottom", anchor: { id, after } },
    marker: verticalMarker(bounds, rect, after),
  };
}

function verticalMarker(bounds: DOMRect, rect: DOMRect, right: boolean): CSSProperties {
  return {
    left: (right ? rect.right : rect.left) - bounds.left - 2,
    top: rect.top - bounds.top,
    height: rect.height,
    width: 4,
  };
}
