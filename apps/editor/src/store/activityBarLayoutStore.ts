import { create } from "zustand";
import type { PanelSide } from "@viritura/ui";

const STORAGE_KEY = "viritura.chrome.activityBarSide";

interface ActivityBarLayoutState {
  side: PanelSide;
  setSide: (side: PanelSide) => void;
  /** Gap between the activity groups that can host the status bar; not persisted. */
  statusSlot: HTMLElement | null;
  setStatusSlot: (statusSlot: HTMLElement | null) => void;
}

function isPanelSide(value: unknown): value is PanelSide {
  return value === "left" || value === "right" || value === "bottom";
}

function readSide(): PanelSide {
  if (typeof window === "undefined") return "left";
  try {
    const stored = window.localStorage.getItem(STORAGE_KEY);
    return isPanelSide(stored) ? stored : "left";
  } catch (error) {
    console.warn("Could not read activity bar placement", error);
    return "left";
  }
}

export const useActivityBarLayoutStore = create<ActivityBarLayoutState>((set) => ({
  side: readSide(),
  setSide: (side) => set({ side }),
  statusSlot: null,
  setStatusSlot: (statusSlot) => set({ statusSlot }),
}));

useActivityBarLayoutStore.subscribe(({ side }, previous) => {
  if (side === previous.side) return;
  try {
    window.localStorage.setItem(STORAGE_KEY, side);
  } catch (error) {
    console.warn("Could not save activity bar placement", error);
  }
});
