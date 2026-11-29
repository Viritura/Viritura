import { create } from "zustand";
import type { ProfileScope } from "../../../../engraveStyle";

export type StylePanelTab = "house" | "layout" | "selection";

interface StyleEditorState {
  tab: StylePanelTab;
  layoutRequest: number;
  /** Profile whose page setup is shown while editing the house style. */
  houseProfile: ProfileScope;
  openLayout: () => void;
  openSelection: () => void;
  openHouse: (profile?: ProfileScope) => void;
}

/** Which Engrave style panel tab is showing. Shared so menus and the toolbar can open it. */
export const useStyleEditorStore = create<StyleEditorState>()((set) => ({
  tab: "layout",
  layoutRequest: 0,
  houseProfile: { kind: "profile", role: "score" },
  openLayout: () => set((state) => ({ tab: "layout", layoutRequest: state.layoutRequest + 1 })),
  openSelection: () => set({ tab: "selection" }),
  openHouse: (profile) => set((state) => ({ tab: "house", houseProfile: profile ?? state.houseProfile })),
}));
