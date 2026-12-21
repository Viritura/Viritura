import type { CSSProperties } from "react";
import type { PanelSide } from "../Panel/Panel";
import {
  isWorkspaceBar,
  orderDockItems,
  WORKSPACE_STATUS_ID,
  WORKSPACE_TRANSPORT_ID,
  type DockOrders,
} from "./dockOrder";

const INSET = 14;
const GAP = 12;
const BOTTOM_PANEL_HEIGHT = 210;
const MIN_BOTTOM_PANEL_HEIGHT = 120;
const MAX_BOTTOM_PANEL_HEIGHT = 500;
export const WORKSPACE_STATUS_ZONE_HEIGHT = 56;
export const STATUS_RAIL_WIDTH = 72;
const PANEL_HANDLE_INSET = 32;

export interface WorkspaceInsets {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

interface DockedSize {
  id: string;
  side: PanelSide;
  width: number;
  height?: number;
}

export function bottomPanelSize(height: number | undefined, workspaceHeight: number, statusSide?: PanelSide) {
  const reserved = INSET + (statusSide === "bottom" ? WORKSPACE_STATUS_ZONE_HEIGHT : 0);
  const max =
    workspaceHeight > 0
      ? Math.max(1, Math.min(MAX_BOTTOM_PANEL_HEIGHT, Math.floor(workspaceHeight / 2) - reserved))
      : MAX_BOTTOM_PANEL_HEIGHT;
  return { size: Math.min(height ?? BOTTOM_PANEL_HEIGHT, max), min: Math.min(MIN_BOTTOM_PANEL_HEIGHT, max), max };
}

export function layoutPanels(
  panels: readonly DockedSize[],
  statusSide: PanelSide | undefined,
  saved?: DockOrders,
  transportSide?: PanelSide,
) {
  const dockIds = (side: PanelSide) => {
    const ids = orderDockItems(
      [
        ...(statusSide === side ? [WORKSPACE_STATUS_ID] : []),
        ...(transportSide === side ? [WORKSPACE_TRANSPORT_ID] : []),
        ...panels.filter((panel) => panel.side === side).map(({ id }) => id),
      ],
      saved?.[side],
    );
    const bars = ids.filter(isWorkspaceBar);
    if (!bars.length) return ids;
    const columns = ids.filter((id) => !isWorkspaceBar(id));
    const index =
      side === "bottom"
        ? (saved?.bottom?.findIndex((id) => bars.some((bar) => bar === id)) ?? -1) > 0
          ? columns.length
          : 0
        : ids.findIndex(isWorkspaceBar);
    columns.splice(index, 0, ...bars);
    return columns;
  };
  const orders = { left: dockIds("left"), right: dockIds("right"), bottom: dockIds("bottom") };
  const hasRail = (side: PanelSide) => side === statusSide || side === transportSide;
  const statusInsideBottom = hasRail("bottom") && !isWorkspaceBar(orders.bottom[0] ?? "");
  const rails = {
    left: hasRail("left") ? STATUS_RAIL_WIDTH : 0,
    right: hasRail("right") ? STATUS_RAIL_WIDTH : 0,
    bottom: hasRail("bottom") ? WORKSPACE_STATUS_ZONE_HEIGHT : 0,
  };
  const columns = orders.bottom.filter((id) => !isWorkspaceBar(id));
  const bottomCount = columns.length;
  const statusAbovePanels = statusInsideBottom && bottomCount > 0;
  const sizes = new Map(panels.map((panel) => [panel.id, panel]));
  const rowHeight = Math.max(0, ...columns.map((id) => sizes.get(id)?.height ?? BOTTOM_PANEL_HEIGHT));
  const bottom = bottomCount ? rails.bottom + INSET + rowHeight : rails.bottom;
  const bottomSpan = 2 * INSET + (bottomCount - 1) * GAP;
  const bottomWidth = `calc((100% - ${bottomSpan}px) / ${bottomCount})`;
  const frames = new Map<string, CSSProperties>();
  const sideBottom = bottomCount ? bottom + GAP : INSET;
  const barStyles: Partial<Record<PanelSide, CSSProperties>> = {
    bottom: statusAbovePanels ? { bottom: INSET + rowHeight } : {},
  };

  function layoutSide(side: "left" | "right") {
    let offset = 0;
    let hasPanel = false;
    for (const id of orders[side]) {
      if (isWorkspaceBar(id)) {
        if (!barStyles[side]) {
          barStyles[side] = { [side]: offset, ...(bottomCount ? { bottom: sideBottom } : {}) };
          offset += STATUS_RAIL_WIDTH;
        }
        continue;
      }
      const width = sizes.get(id)?.width ?? 0;
      offset += hasPanel ? GAP : INSET;
      frames.set(id, { position: "absolute", [side]: offset, top: INSET, bottom: sideBottom, width });
      offset += width;
      hasPanel = true;
    }
    return offset;
  }

  const left = layoutSide("left");
  const right = layoutSide("right");
  if (!bottomCount && rails.bottom) {
    barStyles.bottom = {
      ...barStyles.bottom,
      left: left ? left + GAP : 0,
      right: right ? right + GAP : 0,
    };
  }
  columns.forEach((id, index) => {
    frames.set(id, {
      position: "absolute",
      left: index === 0 ? `${INSET}px` : `calc(${INSET + index * GAP}px + ${index} * ${bottomWidth})`,
      bottom: (statusAbovePanels ? 0 : rails.bottom) + INSET,
      width: bottomWidth,
      height: sizes.get(id)?.height ?? BOTTOM_PANEL_HEIGHT,
    });
  });
  return {
    frames,
    rails,
    orders,
    statusInsideBottom,
    barStyles,
    insets: { left, right, top: 0, bottom },
  };
}

export function getCanvasInsets(
  layout: ReturnType<typeof layoutPanels>,
  panelsHidden: boolean,
  visibleRails: ReadonlySet<PanelSide>,
  recovery: ReadonlySet<PanelSide>,
): WorkspaceInsets {
  const { rails, insets } = layout;
  const occupied = (side: PanelSide) => {
    if (!panelsHidden && recovery.has(side)) return insets[side] + PANEL_HANDLE_INSET;
    if (!panelsHidden && insets[side] > rails[side]) return insets[side];
    return visibleRails.has(side) ? rails[side] : 0;
  };
  return {
    left: occupied("left"),
    right: occupied("right"),
    top: 0,
    bottom: occupied("bottom"),
  };
}
