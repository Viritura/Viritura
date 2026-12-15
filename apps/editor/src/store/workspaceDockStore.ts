import { create } from "zustand";
import { useRef, type RefObject } from "react";
import type { PanelSide, WorkspaceDocking } from "@viritura/ui";
import { isDesktopHost } from "../instrumentProfiles";
import { useStatusBarReveal } from "../hooks/useStatusBarReveal";

const STORAGE_KEY = "viritura.workspace.docking";

interface DockPreferences {
  panelSides: WorkspaceDocking["panelSides"];
  statusSide: PanelSide;
  statusPinned: boolean;
}

interface DockState extends DockPreferences {
  movePanel: (id: string, side: PanelSide) => void;
  moveStatus: (side: PanelSide) => void;
  setStatusPinned: (statusPinned: boolean) => void;
}

function isSide(value: unknown): value is PanelSide {
  return value === "left" || value === "right" || value === "bottom";
}

function readPreferences(): DockPreferences {
  const defaults: DockPreferences = { panelSides: {}, statusSide: "bottom", statusPinned: true };
  if (typeof window === "undefined") return defaults;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (raw === null) return defaults;
    const stored: Partial<DockPreferences> | null = JSON.parse(raw);
    return {
      panelSides: Object.fromEntries(Object.entries(stored?.panelSides ?? {}).filter(([, side]) => isSide(side))),
      statusSide: isSide(stored?.statusSide) ? stored.statusSide : defaults.statusSide,
      statusPinned: typeof stored?.statusPinned === "boolean" ? stored.statusPinned : defaults.statusPinned,
    };
  } catch (error) {
    console.warn("Could not read workspace docking preferences", error);
    return defaults;
  }
}

export const useWorkspaceDockStore = create<DockState>()((set) => ({
  ...readPreferences(),
  movePanel: (id, side) => set(({ panelSides }) => ({ panelSides: { ...panelSides, [id]: side } })),
  moveStatus: (statusSide) => set({ statusSide }),
  setStatusPinned: (statusPinned) => set({ statusPinned }),
}));

useWorkspaceDockStore.subscribe(({ panelSides, statusSide, statusPinned }) => {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify({ panelSides, statusSide, statusPinned }));
  } catch (error) {
    console.warn("Could not save workspace docking preferences", error);
  }
});

interface WorkspaceDock {
  docking: WorkspaceDocking;
  statusVisible: boolean;
  workspaceRef: RefObject<HTMLDivElement | null>;
}

export function useWorkspaceDock(hasStatusBar: boolean): WorkspaceDock {
  const { panelSides, statusSide, statusPinned, movePanel, moveStatus } = useWorkspaceDockStore();
  const workspaceRef = useRef<HTMLDivElement>(null);
  const revealed = useStatusBarReveal(hasStatusBar && !statusPinned, statusSide, workspaceRef);
  return {
    docking: {
      panelSides,
      statusSide,
      onPanelMove: movePanel,
      onStatusMove: moveStatus,
      allowPopout: !isDesktopHost(),
    },
    statusVisible: statusPinned || revealed,
    workspaceRef,
  };
}
