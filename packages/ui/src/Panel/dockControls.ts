import { createContext, useContext, type ReactNode } from "react";

export const PanelDockControls = createContext<ReactNode>(null);

interface DockedPanelResize {
  onCollapse: () => void;
  bottom?: { size: number; min: number; max: number; onResize: (height: number) => void };
}

export const PanelDockResize = createContext<DockedPanelResize | false | null>(null);

export const BottomPanelLayout = createContext(false);

export function useBottomPanelLayout(): boolean {
  return useContext(BottomPanelLayout);
}
