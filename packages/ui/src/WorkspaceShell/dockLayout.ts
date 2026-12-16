import type { CSSProperties } from "react";
import type { PanelSide } from "../Panel/Panel";
import { orderDockItems, WORKSPACE_STATUS_ID, type DockOrders } from "./dockOrder";

const INSET = 14;
const GAP = 12;
const BOTTOM_PANEL_HEIGHT = 210;
export const WORKSPACE_STATUS_ZONE_HEIGHT = 56;
export const STATUS_RAIL_WIDTH = 116;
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
}

export function layoutPanels(panels: readonly DockedSize[], statusSide: PanelSide | undefined, saved?: DockOrders) {
  const dockIds = (side: PanelSide) =>
    orderDockItems(
      [
        ...(statusSide === side ? [WORKSPACE_STATUS_ID] : []),
        ...panels.filter((panel) => panel.side === side).map(({ id }) => id),
      ],
      saved?.[side],
    );
  const bottomIds = dockIds("bottom");
  const statusInsideBottom = statusSide === "bottom" && (saved?.bottom?.indexOf(WORKSPACE_STATUS_ID) ?? -1) > 0;
  if (statusInsideBottom) bottomIds.push(...bottomIds.splice(bottomIds.indexOf(WORKSPACE_STATUS_ID), 1));
  const orders = { left: dockIds("left"), right: dockIds("right"), bottom: bottomIds };
  const rails = {
    left: statusSide === "left" ? STATUS_RAIL_WIDTH : 0,
    right: statusSide === "right" ? STATUS_RAIL_WIDTH : 0,
    bottom: statusSide === "bottom" ? WORKSPACE_STATUS_ZONE_HEIGHT : 0,
  };
  const columns = orders.bottom.filter((id) => id !== WORKSPACE_STATUS_ID);
  const bottomCount = columns.length;
  const statusAbovePanels = statusInsideBottom && bottomCount > 0;
  const bottom = bottomCount ? rails.bottom + INSET + BOTTOM_PANEL_HEIGHT : rails.bottom;
  const bottomSpan = rails.left + rails.right + 2 * INSET + (bottomCount - 1) * GAP;
  const bottomWidth = `calc((100% - ${bottomSpan}px) / ${bottomCount})`;
  const frames = new Map<string, CSSProperties>();
  const widths = new Map(panels.map(({ id, width }) => [id, width]));
  const sideBottom = bottomCount ? `min(${bottom + GAP}px, 50% + ${GAP}px)` : INSET;
  let statusStyle: CSSProperties = statusAbovePanels
    ? { bottom: `clamp(${INSET}px, 50% - ${rails.bottom}px, ${INSET + BOTTOM_PANEL_HEIGHT}px)` }
    : {};

  function layoutSide(side: "left" | "right") {
    let offset = 0;
    let hasPanel = false;
    for (const id of orders[side]) {
      if (id === WORKSPACE_STATUS_ID) {
        statusStyle = { [side]: offset, ...(bottomCount ? { bottom: sideBottom } : {}) };
        offset += STATUS_RAIL_WIDTH;
        continue;
      }
      const width = widths.get(id) ?? 0;
      offset += hasPanel ? GAP : INSET;
      frames.set(id, { position: "absolute", [side]: offset, top: INSET, bottom: sideBottom, width });
      offset += width;
      hasPanel = true;
    }
    return offset;
  }

  const left = layoutSide("left");
  const right = layoutSide("right");
  columns.forEach((id, index) => {
    frames.set(id, {
      position: "absolute",
      left: `calc(${rails.left + INSET + index * GAP}px + ${index} * ${bottomWidth})`,
      bottom: (statusAbovePanels ? 0 : rails.bottom) + INSET,
      width: bottomWidth,
      height: BOTTOM_PANEL_HEIGHT,
      maxHeight: `calc(50% - ${rails.bottom + INSET}px)`,
    });
  });
  return {
    frames,
    rails,
    orders,
    statusInsideBottom,
    statusStyle,
    handleOffset: orders.left[0] === WORKSPACE_STATUS_ID ? rails.left : 0,
    insets: { left, right, top: 0, bottom },
  };
}

export function getCanvasInsets(
  layout: ReturnType<typeof layoutPanels>,
  panelsHidden: boolean,
  statusVisible: boolean,
  showPanelHandle: boolean,
): WorkspaceInsets {
  const { rails, insets } = layout;
  const occupied = (side: PanelSide) => {
    if (!panelsHidden && insets[side] > rails[side]) return insets[side];
    return statusVisible ? rails[side] : 0;
  };
  return {
    left: Math.max(occupied("left"), showPanelHandle && !panelsHidden ? layout.handleOffset + PANEL_HANDLE_INSET : 0),
    right: occupied("right"),
    top: 0,
    bottom: occupied("bottom"),
  };
}
