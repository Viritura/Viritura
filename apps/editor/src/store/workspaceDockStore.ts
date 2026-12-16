import { create } from "zustand";
import { useRef, type RefObject } from "react";
import { WORKSPACE_STATUS_ID, type PanelSide, type WorkspaceDocking } from "@viritura/ui";
import { isDesktopHost } from "../instrumentProfiles";
import { useStatusBarReveal } from "../hooks/useStatusBarReveal";

const STORAGE_KEY = "viritura.workspace.docking";

interface DockPreferences {
  panelSides: WorkspaceDocking["panelSides"];
  statusSide: PanelSide;
  statusPinned: boolean;
  fullscreenFocus: boolean;
  orders: NonNullable<WorkspaceDocking["orders"]>;
}

interface DockState extends DockPreferences {
  move: WorkspaceDocking["onMove"];
  setStatusPinned: (statusPinned: boolean) => void;
  setFullscreenFocus: (fullscreenFocus: boolean) => void;
}

function isSide(value: unknown): value is PanelSide {
  return value === "left" || value === "right" || value === "bottom";
}

function readPreferences(): DockPreferences {
  const defaults: DockPreferences = {
    panelSides: {},
    statusSide: "bottom",
    statusPinned: true,
    fullscreenFocus: true,
    orders: {},
  };
  if (typeof window === "undefined") return defaults;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (raw === null) return defaults;
    const stored: Partial<DockPreferences> | null = JSON.parse(raw);
    return {
      panelSides: Object.fromEntries(Object.entries(stored?.panelSides ?? {}).filter(([, side]) => isSide(side))),
      statusSide: isSide(stored?.statusSide) ? stored.statusSide : defaults.statusSide,
      statusPinned: typeof stored?.statusPinned === "boolean" ? stored.statusPinned : defaults.statusPinned,
      fullscreenFocus: typeof stored?.fullscreenFocus === "boolean" ? stored.fullscreenFocus : defaults.fullscreenFocus,
      orders: Object.fromEntries(
        Object.entries(stored?.orders ?? {}).filter(
          ([side, order]) =>
            isSide(side) && Array.isArray(order) && order.every((id: unknown) => typeof id === "string"),
        ),
      ),
    };
  } catch (error) {
    console.warn("Could not read workspace docking preferences", error);
    return defaults;
  }
}

function mergeDockOrder(previous: readonly string[], visible: readonly string[], side: PanelSide): string[] {
  const active = new Set(visible);
  let next = 0;
  const merged = previous.map((id) => (active.has(id) ? (visible[next++] ?? id) : id));
  merged.push(...visible.slice(next));
  if (side !== "bottom" || !visible.includes(WORKSPACE_STATUS_ID)) return merged;
  const inside = (visible.length > 1 ? visible : previous).indexOf(WORKSPACE_STATUS_ID) > 0;
  const panels = merged.filter((id) => id !== WORKSPACE_STATUS_ID);
  return inside ? [...panels, WORKSPACE_STATUS_ID] : [WORKSPACE_STATUS_ID, ...panels];
}

export const useWorkspaceDockStore = create<DockState>()((set) => ({
  ...readPreferences(),
  move: (id, side, order) =>
    set(({ panelSides, orders }) => {
      const nextOrders = {
        left: orders.left?.filter((item) => item !== id),
        right: orders.right?.filter((item) => item !== id),
        bottom: orders.bottom?.filter((item) => item !== id),
        [side]: mergeDockOrder(orders[side] ?? [], order, side),
      };
      return id === WORKSPACE_STATUS_ID
        ? { statusSide: side, orders: nextOrders }
        : { panelSides: { ...panelSides, [id]: side }, orders: nextOrders };
    }),
  setStatusPinned: (statusPinned) => set({ statusPinned }),
  setFullscreenFocus: (fullscreenFocus) => set({ fullscreenFocus }),
}));

useWorkspaceDockStore.subscribe(({ panelSides, statusSide, statusPinned, fullscreenFocus, orders }) => {
  try {
    window.localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({ panelSides, statusSide, statusPinned, fullscreenFocus, orders }),
    );
  } catch (error) {
    console.warn("Could not save workspace docking preferences", error);
  }
});

interface WorkspaceDock {
  docking: WorkspaceDocking;
  statusVisible: boolean;
  workspaceRef: RefObject<HTMLDivElement | null>;
}

export function useWorkspaceDock(hasStatusBar: boolean, forceStatusReveal = false): WorkspaceDock {
  const { panelSides, statusSide, statusPinned, orders, move } = useWorkspaceDockStore();
  const workspaceRef = useRef<HTMLDivElement>(null);
  const pinned = statusPinned && !forceStatusReveal;
  const revealed = useStatusBarReveal(hasStatusBar && !pinned, statusSide, workspaceRef);
  return {
    docking: {
      panelSides,
      statusSide,
      orders,
      onMove: move,
      allowPopout: !isDesktopHost(),
    },
    statusVisible: pinned || revealed,
    workspaceRef,
  };
}
