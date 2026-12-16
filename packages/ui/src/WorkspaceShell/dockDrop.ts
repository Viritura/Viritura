import type { CSSProperties, PointerEvent } from "react";
import { isWorkspaceBar, type DockTarget } from "./dockOrder";
import type { WorkspaceChromeSlot } from "./chromeSlots";
import { restingRect } from "./dockMotion";

export const DOCK_SIDES = ["left", "right", "bottom"] as const;
const TARGET_SIZE = 80;
const GAP_TOLERANCE = 6;
export const BOTTOM_DROP_ZONE = { bottom: 8, height: 64, left: 8, right: 8 };

export interface DockDrop {
  target: DockTarget;
  marker?: CSSProperties;
}

export interface DockDragPreview {
  /** Dock the item is leaving, or null when it leaves an external host. */
  from: DockTarget["side"] | null;
  moving: string;
  drop: DockDrop | null;
}

export interface DockDropContext {
  shell?: Element | null;
  slots?: readonly WorkspaceChromeSlot[];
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

export function findDockDrop(event: PointerEvent, moving: string, context: DockDropContext = {}): DockDrop | null {
  if (isWorkspaceBar(moving)) {
    const slot = context.slots?.find(
      ({ bars, element }) =>
        !bars.includes(moving) && hit(element.getBoundingClientRect(), event.clientX, event.clientY, GAP_TOLERANCE),
    );
    if (slot) return { target: { side: slot.side, slot: slot.id } };
  }
  return findShellDrop(event, moving, context.shell ?? event.currentTarget.closest("[data-workspace-shell]"));
}

function findShellDrop(
  { clientX: x, clientY: y }: PointerEvent,
  moving: string,
  shell: Element | null | undefined,
): DockDrop | null {
  const bounds = shell?.getBoundingClientRect();
  if (!shell || !bounds || !hit(bounds, x, y)) return null;

  const items = Array.from(shell.querySelectorAll<HTMLElement>("[data-dock-item]"), (element) => ({
    id: element.dataset.dockItem,
    side: DOCK_SIDES.find((side) => side === element.dataset.side),
    rect: restingRect(element),
  }));
  // The bottom highlight spans the side docks, including the dragged item's resting frame.
  const { bottom, height, left, right } = BOTTOM_DROP_ZONE;
  const inBottomZone =
    x >= bounds.left + left &&
    x <= bounds.right - right &&
    y >= bounds.bottom - bottom - height &&
    y <= bounds.bottom - bottom;
  const candidates = inBottomZone ? items.filter(({ side }) => side === "bottom") : items;
  const item =
    candidates.find(({ rect }) => hit(rect, x, y)) ?? candidates.find(({ rect }) => hit(rect, x, y, GAP_TOLERANCE));
  if (!item?.side || !item.id) {
    return inBottomZone ? { target: { side: "bottom" } } : edgeDrop(bounds, x, y, items, moving);
  }
  if (item.id === moving) return null;
  return itemDrop(bounds, x, y, moving, item, items);
}

function itemDrop(
  bounds: DOMRect,
  x: number,
  y: number,
  moving: string,
  { side, id, rect }: DockRect,
  items: DockRect[],
): DockDrop | null {
  if (!id || !side) return null;
  if (isWorkspaceBar(id) && isWorkspaceBar(moving)) {
    if (side === "bottom") return columnDrop(bounds, rect, id, x);
    const after = y >= rect.top + rect.height / 2;
    return {
      target: { side, anchor: { id, after } },
      marker: {
        top: (after ? rect.bottom : rect.top) - bounds.top,
        left: rect.left - bounds.left,
        width: rect.width,
        height: 4,
      },
    };
  }
  if (side === "bottom" && isWorkspaceBar(id)) {
    const column = items.find(
      (entry) =>
        entry.side === "bottom" &&
        entry.id !== undefined &&
        !isWorkspaceBar(entry.id) &&
        x >= entry.rect.left &&
        x <= entry.rect.right &&
        entry.rect.width > 0,
    );
    return column?.id ? columnDrop(bounds, column.rect, column.id, x) : { target: { side } };
  }
  if (side === "bottom") {
    if (!isWorkspaceBar(moving)) return columnDrop(bounds, rect, id, x);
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
  const side = DOCK_SIDES[distances.indexOf(nearest)];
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
