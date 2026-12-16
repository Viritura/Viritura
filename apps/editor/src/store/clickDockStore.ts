import { useLayoutEffect, type ReactNode } from "react";
import { create } from "zustand";
import { useClickCanvasConfig } from "./clickCanvasStore";

interface ClickDockBars {
  status: ReactNode;
  transport: ReactNode;
}

const EMPTY_BARS: ClickDockBars = { status: null, transport: null };
export const useClickDockStore = create<ClickDockBars>()(() => EMPTY_BARS);

export function useClickWorkspaceState() {
  const config = useClickCanvasConfig();
  const hasClickStatus = useClickDockStore((state) => state.status !== null);
  const hasClickTransport = useClickDockStore((state) => state.transport !== null);
  return { config, hasClickStatus, hasClickTransport };
}

/** The player stays mounted as the workspace moves its controls between hosts. */
export function usePublishClickDock(enabled: boolean, status: ReactNode, transport: ReactNode) {
  useLayoutEffect(() => {
    if (enabled) useClickDockStore.setState({ status, transport });
  }, [enabled, status, transport]);
  useLayoutEffect(() => {
    if (enabled) return () => useClickDockStore.setState(EMPTY_BARS);
  }, [enabled]);
}
