import { create } from "zustand";
import { DEFAULT_READER_VIEW_SETTINGS, parseReaderViewSettings, type ReaderViewSettings } from "./readerViewSettings";

/** Per-device storage: reader view preferences never travel with the score. */
export const READER_VIEW_STORAGE_KEY = "viritura.readerView";

/** A settings patch; an explicit `undefined` clears that override. */
export type ReaderViewSettingsPatch = { readonly [K in keyof ReaderViewSettings]?: ReaderViewSettings[K] | undefined };

export interface ReaderViewState {
  readonly settings: ReaderViewSettings;
  readonly updateSettings: (patch: ReaderViewSettingsPatch) => void;
  readonly resetSettings: () => void;
}

function loadSettings(): ReaderViewSettings {
  if (typeof window === "undefined") return DEFAULT_READER_VIEW_SETTINGS;
  try {
    const raw = window.localStorage.getItem(READER_VIEW_STORAGE_KEY);
    return raw ? parseReaderViewSettings(JSON.parse(raw)) : DEFAULT_READER_VIEW_SETTINGS;
  } catch {
    return DEFAULT_READER_VIEW_SETTINGS;
  }
}

function saveSettings(settings: ReaderViewSettings): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(READER_VIEW_STORAGE_KEY, JSON.stringify(settings));
  } catch {
    // Storage can be unavailable (private mode); the session keeps working.
  }
}

export const useReaderViewStore = create<ReaderViewState>()((set, get) => ({
  settings: loadSettings(),
  updateSettings: (patch) => {
    const settings = parseReaderViewSettings({ ...get().settings, ...patch });
    set({ settings });
    saveSettings(settings);
  },
  resetSettings: () => {
    set({ settings: DEFAULT_READER_VIEW_SETTINGS });
    saveSettings(DEFAULT_READER_VIEW_SETTINGS);
  },
}));
