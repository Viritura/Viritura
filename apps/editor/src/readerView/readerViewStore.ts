import { create } from "zustand";
import { DEFAULT_READER_VIEW_SETTINGS, parseReaderViewSettings, type ReaderViewSettings } from "./readerViewSettings";

/** Per-device storage: reader view preferences never travel with the score. */
const READER_VIEW_STORAGE_KEY = "viritura.readerView";

/** A settings patch; an explicit `undefined` clears that override. */
type ReaderViewSettingsPatch = { readonly [K in keyof ReaderViewSettings]?: ReaderViewSettings[K] | undefined };

export interface ReaderViewState {
  readonly settings: ReaderViewSettings;
  readonly updateSettings: (patch: ReaderViewSettingsPatch) => void;
  /** Clear staff and spacing overrides; Responsive mode stays as it is. */
  readonly resetOverrides: () => void;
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
  resetOverrides: () => {
    const settings = parseReaderViewSettings({
      ...get().settings,
      staffSizeMm: undefined,
      systemSpacing: undefined,
      noteSpacing: undefined,
    });
    set({ settings });
    saveSettings(settings);
  },
}));

export function setReaderResponsive(responsive: boolean): void {
  useReaderViewStore.getState().updateSettings({ responsive });
}
