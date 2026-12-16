import { create } from "zustand";
import { arrayMove } from "@dnd-kit/sortable";
import { ACTIVITY_DEFINITIONS, type ActivityDefinition, type ActivityView } from "../components/activityRegistry";

const STORAGE_KEY = "viritura.chrome.activityBarItems";

const ALL_VIEWS: readonly ActivityView[] = ACTIVITY_DEFINITIONS.map((item) => item.view);

interface StoredActivityBarItems {
  order: ActivityView[];
  hidden: ActivityView[];
}

interface ActivityBarItemsState extends StoredActivityBarItems {
  setPinned: (view: ActivityView, pinned: boolean) => void;
  moveActivity: (from: string | number, to: string | number) => void;
  reset: () => void;
}

export interface ResolvedActivityItem {
  readonly definition: ActivityDefinition;
  /** False for an unpinned activity shown only while it is open. */
  readonly pinned: boolean;
}

function isActivityView(value: unknown): value is ActivityView {
  return typeof value === "string" && (ALL_VIEWS as readonly string[]).includes(value);
}

/** Known views in the stored order, followed by any views added since the order was saved. */
export function normalizeActivityOrder(order: readonly unknown[]): ActivityView[] {
  const known = [...new Set(order.filter(isActivityView))];
  return [...known, ...ALL_VIEWS.filter((view) => !known.includes(view))];
}

/** Pinned activities in order, plus the active activity in its slot when it is unpinned. */
export function resolveActivityBarItems(
  order: readonly ActivityView[],
  hidden: readonly ActivityView[],
  activeView: ActivityView,
): ResolvedActivityItem[] {
  const byView = new Map(ACTIVITY_DEFINITIONS.map((item) => [item.view, item]));
  return normalizeActivityOrder(order).flatMap((view) => {
    const definition = byView.get(view);
    const pinned = !hidden.includes(view);
    if (!definition || (!pinned && view !== activeView)) return [];
    return [{ definition, pinned }];
  });
}

function readStored(): StoredActivityBarItems {
  const fallback = { order: [...ALL_VIEWS], hidden: [] };
  if (typeof window === "undefined") return fallback;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return fallback;
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== "object" || parsed === null) return fallback;
    const { order, hidden } = parsed as Record<string, unknown>;
    return {
      order: normalizeActivityOrder(Array.isArray(order) ? order : []),
      hidden: Array.isArray(hidden) ? [...new Set(hidden.filter(isActivityView))] : [],
    };
  } catch (error) {
    console.warn("Could not read activity bar items", error);
    return fallback;
  }
}

export const useActivityBarItemsStore = create<ActivityBarItemsState>((set) => ({
  ...readStored(),
  setPinned: (view, pinned) =>
    set((state) => ({
      hidden: pinned ? state.hidden.filter((item) => item !== view) : [...new Set([...state.hidden, view])],
    })),
  moveActivity: (from, to) =>
    set((state) => {
      const start = state.order.findIndex((view) => view === from && !state.hidden.includes(view));
      const end = state.order.findIndex((view) => view === to && !state.hidden.includes(view));
      if (start < 0 || end < 0 || start === end) return state;
      return { order: arrayMove(state.order, start, end) };
    }),
  reset: () => set({ order: [...ALL_VIEWS], hidden: [] }),
}));

useActivityBarItemsStore.subscribe(({ order, hidden }, previous) => {
  if (order === previous.order && hidden === previous.hidden) return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify({ order, hidden }));
  } catch (error) {
    console.warn("Could not save activity bar items", error);
  }
});
