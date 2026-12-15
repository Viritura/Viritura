import type { CSSProperties } from "react";
import type { PanelSide } from "../Panel/Panel";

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
  side: PanelSide;
  width: number;
}

export function layoutPanels(panels: readonly DockedSize[], statusSide: PanelSide | undefined) {
  const rails = {
    left: statusSide === "left" ? STATUS_RAIL_WIDTH : 0,
    right: statusSide === "right" ? STATUS_RAIL_WIDTH : 0,
    bottom: statusSide === "bottom" ? WORKSPACE_STATUS_ZONE_HEIGHT : 0,
  };
  const cursors = { left: rails.left + INSET, right: rails.right + INSET };
  const bottomCount = panels.filter(({ side }) => side === "bottom").length;
  const bottom = bottomCount ? rails.bottom + INSET + BOTTOM_PANEL_HEIGHT : rails.bottom;
  const bottomSpan = rails.left + rails.right + 2 * INSET + (bottomCount - 1) * GAP;
  const bottomWidth = `calc((100% - ${bottomSpan}px) / ${bottomCount})`;
  let bottomIndex = 0;
  const frames = panels.map(({ side, width }): CSSProperties => {
    if (side === "bottom") {
      const index = bottomIndex++;
      return {
        position: "absolute",
        left: `calc(${rails.left + INSET + index * GAP}px + ${index} * ${bottomWidth})`,
        bottom: rails.bottom + INSET,
        width: bottomWidth,
        height: BOTTOM_PANEL_HEIGHT,
        maxHeight: `calc(50% - ${rails.bottom + INSET}px)`,
      };
    }

    const offset = cursors[side];
    cursors[side] += width + GAP;
    return {
      position: "absolute",
      [side]: offset,
      top: INSET,
      bottom: bottomCount ? `min(${bottom + GAP}px, 50% + ${GAP}px)` : INSET,
      width,
    };
  });
  return {
    frames,
    rails,
    insets: {
      left: cursors.left === rails.left + INSET ? rails.left : cursors.left - GAP,
      right: cursors.right === rails.right + INSET ? rails.right : cursors.right - GAP,
      top: 0,
      bottom,
    },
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
    left: Math.max(occupied("left"), showPanelHandle && !panelsHidden ? rails.left + PANEL_HANDLE_INSET : 0),
    right: occupied("right"),
    top: 0,
    bottom: occupied("bottom"),
  };
}
