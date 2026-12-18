import type { ComponentType, ReactNode } from "react";
import {
  Bug,
  ChartNoAxesGantt,
  CircleUserRound,
  FileInput,
  Gauge,
  KeyboardMusic,
  Music,
  Palette,
  PanelLeft,
  Play,
} from "lucide-react";
import { InstrumentProfilesPanel, isDesktopHost } from "../../instrumentProfiles";
import { ActivityBarPanel } from "./panels/ActivityBarPanel";
import { AppearancePanel } from "./panels/AppearancePanel";
import { ImportPanel } from "./panels/ImportPanel";
import { RenderingPanel } from "./panels/RenderingPanel";
import { LayoutDebugPanel } from "./panels/LayoutDebugPanel";
import { PaginationDebugPanel } from "../../debug/pagination";
import { AccountPanel } from "./panels/AccountPanel";
import { MidiInputPanel } from "./panels/MidiInputPanel";
import { PlaybackPanel } from "./panels/PlaybackPanel";
import { ChordTrackPanel } from "./panels/ChordTrackPanel";

/** Rail groups, in display order. */
export const SETTINGS_GROUPS = ["General", "Audio", "Files", "Advanced"] as const;

type SettingsGroup = (typeof SETTINGS_GROUPS)[number];
export interface SettingsCategory {
  /** Stable id — also the nav value and the panel's DOM id suffix. */
  id: string;
  /** Rail row label and detail-pane title. */
  label: string;
  group: SettingsGroup;
  icon: ReactNode;
  /** One line under the detail title saying what this category covers. */
  description: string;
  /**
   * Extra search terms that don't appear in the label — the words a user is
   * likely to type when they can't remember what the category is called.
   */
  keywords: readonly string[];
  Panel: ComponentType;
  /** Search terms for controls that only appear in the desktop app. */
  desktopKeywords?: readonly string[];
}

/**
 * The single source of truth for the settings dialog.
 *
 * The rail, the search index, and the detail pane are all derived from this
 * list, so adding a category is a one-entry change rather than an edit in
 * four places.
 */
const SETTINGS_CATEGORIES: readonly SettingsCategory[] = [
  {
    id: "account",
    label: "Account",
    group: "General",
    icon: <CircleUserRound size={14} />,
    description: "Identity, connected accounts, sign-in security, and account management.",
    keywords: ["profile", "email", "password", "github", "google", "two-factor", "2fa", "sign out"],
    Panel: AccountPanel,
  },
  {
    id: "appearance",
    label: "Appearance",
    group: "General",
    icon: <Palette size={14} />,
    description: "Editor chrome and colour theme.",
    keywords: ["theme", "dark", "light", "midnight", "colour", "color", "contrast"],
    Panel: AppearancePanel,
  },
  {
    id: "activity-bar",
    label: "Activity Bar",
    group: "General",
    icon: <PanelLeft size={14} />,
    description: "Which activities are pinned to the activity bar, and their order.",
    keywords: ["pin", "unpin", "hide", "show", "reorder", "customize", "sidebar", "rail", "views"],
    Panel: ActivityBarPanel,
  },
  {
    id: "chord-track",
    label: "Chord track",
    group: "General",
    icon: <ChartNoAxesGantt size={14} />,
    description: "Horizon track position, vertical stickiness, entry grid, and audition preferences.",
    keywords: [
      "chords",
      "harmony",
      "quarter",
      "eighths",
      "sixteenths",
      "snap",
      "alt",
      "drag",
      "preview",
      "sticky",
      "vertical",
      "above",
      "below",
    ],
    Panel: ChordTrackPanel,
  },
  {
    id: "playback",
    label: "Playback & Output",
    group: "Audio",
    icon: <Play size={14} />,
    description: "Audio output, transport controls, playback following, and metronome preferences.",
    keywords: [
      "transport",
      "time",
      "follow",
      "playhead",
      "metronome",
      "click track",
      "player",
      "flash",
      "pulse",
      "visual",
      "sound",
      "woodblock",
      "oscillator",
      "offline",
      "download",
      "sounds",
    ],
    desktopKeywords: [
      "render",
      "native",
      "web",
      "browser",
      "mixer",
      "vst",
      "default reverb",
      "fx",
      "effect",
      "plugin",
      "hall",
      "space",
    ],
    Panel: PlaybackPanel,
  },
  {
    id: "instrument-profiles",
    label: "Instrument Profiles",
    group: "Audio",
    icon: <Music size={14} />,
    description: "Sound sources used for playback, including VST profiles.",
    keywords: ["vst", "plugin", "soundfont", "virituraSounds", "sampler", "instrument"],
    Panel: InstrumentProfilesPanel,
  },
  {
    id: "import",
    label: "Import",
    group: "Files",
    icon: <FileInput size={14} />,
    description: "How MNX and MusicXML files are interpreted when opened.",
    keywords: ["mnx", "musicxml", "open", "vendor", "extensions", "stems", "metronome"],
    Panel: ImportPanel,
  },
  {
    id: "midi-input",
    label: "MIDI Input",
    group: "Audio",
    icon: <KeyboardMusic size={14} />,
    description: "Controller access, performance and control inputs, profiles, and diagnostics.",
    keywords: ["keyboard", "controller", "web midi", "input", "note", "velocity", "cc", "pedal", "debug", "monitor"],
    Panel: MidiInputPanel,
  },
  {
    id: "rendering",
    label: "Rendering",
    group: "Advanced",
    icon: <Gauge size={14} />,
    description: "Diagnostic overlays for the canvas renderer.",
    keywords: ["performance", "fps", "hitbox", "tile", "cache", "debug", "overlay"],
    Panel: RenderingPanel,
  },
  {
    id: "layout-debug",
    label: "Layout Debug",
    group: "Advanced",
    icon: <Bug size={14} />,
    description: "Spacing and placement guides from the engraving engine.",
    keywords: ["spacing", "bbox", "system", "staff", "gap", "debug", "overlay", "engrave"],
    Panel: LayoutDebugPanel,
  },
  {
    id: "pagination-debug",
    label: "Page & System Debug",
    group: "Advanced",
    icon: <Bug size={14} />,
    description: "Page turns, rest windows, page capacity and system density.",
    keywords: ["page", "turn", "rest", "capacity", "density", "system", "debug", "overlay", "break"],
    Panel: PaginationDebugPanel,
  },
];

/** The categories with search terms appropriate to the current host, in registry order. */
export function availableCategories(): SettingsCategory[] {
  const desktop = isDesktopHost();
  return SETTINGS_CATEGORIES.map((category) =>
    desktop && category.desktopKeywords
      ? { ...category, keywords: [...category.keywords, ...category.desktopKeywords] }
      : category,
  );
}
