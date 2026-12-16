import { create } from "zustand";
import { useRef, type RefObject } from "react";
import {
  mergeDockOrder,
  WORKSPACE_STATUS_ID,
  WORKSPACE_TRANSPORT_ID,
  type PanelSide,
  type WorkspaceBarId,
  type WorkspaceChromeSlot,
  type WorkspaceChromeSlotId,
  type WorkspaceDocking,
} from "@viritura/ui";
import { isDesktopHost } from "../instrumentProfiles";
import { useActivityBarLayoutStore } from "./activityBarLayoutStore";
import { useStatusBarReveal } from "../hooks/useStatusBarReveal";

const STORAGE_KEY = "viritura.workspace.docking";

interface DockPreferences {
  panelSides: WorkspaceDocking["panelSides"];
  statusSide: PanelSide;
  statusHost: WorkspaceChromeSlotId | null;
  transportSide: PanelSide;
  transportHost: WorkspaceChromeSlotId | null;
  statusPinned: boolean;
  fullscreenFocus: boolean;
  orders: NonNullable<WorkspaceDocking["orders"]>;
}

interface DockState extends DockPreferences {
  move: WorkspaceDocking["onMove"];
  setStatusPinned: (statusPinned: boolean) => void;
  moveToSlot: (id: WorkspaceBarId, slot: WorkspaceChromeSlotId) => void;
  setFullscreenFocus: (fullscreenFocus: boolean) => void;
}

function isSide(value: unknown): value is PanelSide {
  return value === "left" || value === "right" || value === "bottom";
}

function readHost(value: unknown, fallback: WorkspaceChromeSlotId | null) {
  return value === "activity" || value === "navbar" || value === null ? value : fallback;
}

function readPreferences(): DockPreferences {
  const defaults: DockPreferences = {
    panelSides: {},
    statusSide: "bottom",
    statusHost: null,
    transportSide: "bottom",
    transportHost: "navbar",
    statusPinned: true,
    fullscreenFocus: true,
    orders: {},
  };
  if (typeof window === "undefined") return defaults;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (raw === null) return defaults;
    const stored: (Partial<DockPreferences> & { statusInActivityBar?: boolean }) | null = JSON.parse(raw);
    const statusHost = readHost(stored?.statusHost, stored?.statusInActivityBar === true ? "activity" : null);
    const transportHost = readHost(stored?.transportHost, defaults.transportHost);
    return {
      panelSides: Object.fromEntries(Object.entries(stored?.panelSides ?? {}).filter(([, side]) => isSide(side))),
      statusSide: isSide(stored?.statusSide) ? stored.statusSide : defaults.statusSide,
      statusHost,
      transportSide: isSide(stored?.transportSide) ? stored.transportSide : defaults.transportSide,
      transportHost: statusHost === "navbar" && transportHost === "navbar" ? null : transportHost,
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
      if (id === WORKSPACE_STATUS_ID) return { statusSide: side, statusHost: null, orders: nextOrders };
      if (id === WORKSPACE_TRANSPORT_ID) return { transportSide: side, transportHost: null, orders: nextOrders };
      return { panelSides: { ...panelSides, [id]: side }, orders: nextOrders };
    }),
  setStatusPinned: (statusPinned) => set({ statusPinned }),
  moveToSlot: (id, slot) =>
    set(({ statusHost, statusSide, transportHost, transportSide, orders }) => {
      if (id === WORKSPACE_STATUS_ID) {
        return slot === "navbar" && transportHost === slot
          ? {
              statusHost: slot,
              transportHost: statusHost,
              transportSide: statusHost ? transportSide : statusSide,
              orders: statusHost ? orders : swapOrderIds(orders),
            }
          : { statusHost: slot };
      }
      return slot === "navbar" && statusHost === slot
        ? {
            transportHost: slot,
            statusHost: transportHost,
            statusSide: transportHost ? statusSide : transportSide,
            orders: transportHost ? orders : swapOrderIds(orders),
          }
        : { transportHost: slot };
    }),
  setFullscreenFocus: (fullscreenFocus) => set({ fullscreenFocus }),
}));

function swapOrderIds(orders: DockPreferences["orders"]): DockPreferences["orders"] {
  return Object.fromEntries(
    Object.entries(orders).map(([side, order]) => [
      side,
      order.map((id) =>
        id === WORKSPACE_STATUS_ID ? WORKSPACE_TRANSPORT_ID : id === WORKSPACE_TRANSPORT_ID ? WORKSPACE_STATUS_ID : id,
      ),
    ]),
  );
}

useWorkspaceDockStore.subscribe(
  ({ panelSides, statusSide, statusHost, transportSide, transportHost, statusPinned, fullscreenFocus, orders }) => {
    try {
      window.localStorage.setItem(
        STORAGE_KEY,
        JSON.stringify({
          panelSides,
          statusSide,
          statusHost,
          transportSide,
          transportHost,
          statusPinned,
          fullscreenFocus,
          orders,
        }),
      );
    } catch (error) {
      console.warn("Could not save workspace docking preferences", error);
    }
  },
);

export const useNavbarDockHost = create<{
  element: HTMLDivElement | null;
  setElement: (element: HTMLDivElement | null) => void;
}>()((set) => ({ element: null, setElement: (element) => set({ element }) }));

interface WorkspaceDock {
  docking: WorkspaceDocking;
  statusVisible: boolean;
  workspaceRef: RefObject<HTMLDivElement | null>;
}

export function useWorkspaceDock(hasStatusBar: boolean, forceStatusReveal = false): WorkspaceDock {
  const { panelSides, statusSide, statusHost, transportSide, transportHost, statusPinned, orders, move, moveToSlot } =
    useWorkspaceDockStore();
  const activityElement = useActivityBarLayoutStore((state) => state.statusSlot);
  const activitySide = useActivityBarLayoutStore((state) => state.side);
  const navbarElement = useNavbarDockHost((state) => state.element);
  const workspaceRef = useRef<HTMLDivElement>(null);
  const chromeSlots: WorkspaceChromeSlot[] = [];
  const barsIn = (id: WorkspaceChromeSlotId) => [
    ...(statusHost === id ? ([WORKSPACE_STATUS_ID] as const) : []),
    ...(transportHost === id ? ([WORKSPACE_TRANSPORT_ID] as const) : []),
  ];
  if (activityElement)
    chromeSlots.push({
      id: "activity",
      element: activityElement,
      label: "activity bar",
      side: activitySide,
      bars: barsIn("activity"),
    });
  if (navbarElement)
    chromeSlots.push({
      id: "navbar",
      element: navbarElement,
      label: "top navigation",
      side: "bottom",
      bars: barsIn("navbar"),
    });
  const pinned = (statusPinned && !forceStatusReveal) || chromeSlots.some(({ id }) => id === statusHost);
  const revealed = useStatusBarReveal(hasStatusBar && !pinned, statusSide, workspaceRef);
  return {
    docking: {
      panelSides,
      statusSide,
      transportSide,
      orders,
      onMove: move,
      allowPopout: !isDesktopHost(),
      chromeSlots,
      onMoveToSlot: moveToSlot,
    },
    statusVisible: pinned || revealed,
    workspaceRef,
  };
}
