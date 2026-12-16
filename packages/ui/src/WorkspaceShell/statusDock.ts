import { createContext, useContext } from "react";
import type { PanelSide } from "../Panel/Panel";

export const StatusDock = createContext<PanelSide>("bottom");

const OVERLAY_SIDE = { bottom: "top", left: "right", right: "left" } as const;

export function useStatusDock() {
  const side = useContext(StatusDock);
  return { vertical: side !== "bottom", overlaySide: OVERLAY_SIDE[side] };
}
