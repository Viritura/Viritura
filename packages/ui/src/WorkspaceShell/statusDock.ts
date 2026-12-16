import { createContext, useContext } from "react";
import type { PanelSide } from "../Panel/Panel";

export const StatusDock = createContext<PanelSide | null>(null);

const OVERLAY_SIDE = { bottom: "top", left: "right", right: "left" } as const;

export function getStatusZoneRect(workspace: HTMLElement): DOMRect | null {
  const zone = workspace.querySelector<HTMLElement>("[data-workspace-status-zone]");
  const rect = (zone?.closest("[data-workspace-bar-rail]") ?? zone)?.getBoundingClientRect();
  return rect && rect.width > 0 && rect.height > 0 ? rect : null;
}

export function useStatusDock() {
  const dock = useContext(StatusDock);
  const side = dock ?? "bottom";
  return { docked: dock !== null, vertical: side !== "bottom", overlaySide: OVERLAY_SIDE[side] };
}
