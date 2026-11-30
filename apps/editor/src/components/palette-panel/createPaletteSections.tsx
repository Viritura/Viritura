import { createStructureSections } from "./structureSections";
import { createRhythmSections } from "./rhythmSections";
import { createConnectionSections } from "./connectionSections";
import { createMarkingSections } from "./markingSections";
import { createDirectionSections } from "./directionSections";
import { createTextSections } from "./textSections";
import type { PaletteSectionDefinition, PaletteSectionVisibility } from "./types";
import type { PaletteItem } from "../palette";
import type { usePaletteStructureActions } from "./usePaletteStructureActions";
import type { usePaletteRhythmActions } from "./usePaletteRhythmActions";
import type { usePaletteConnectionActions } from "./usePaletteConnectionActions";
import type { usePaletteMarkingActions } from "./usePaletteMarkingActions";
import type { usePaletteDirectionActions } from "./usePaletteDirectionActions";
import type { usePaletteTextActions } from "./usePaletteTextActions";

const DEFAULT_SECTION_ORDER = [
  "clef",
  "keysig",
  "timesig",
  "tuplets",
  "barline",
  "tremolos",
  "repeats-navigation",
  "articulations",
  "note-markings",
  "ties-slurs",
  "ornaments",
  "breath-fermata",
  "dynamics",
  "text",
  "fingering",
  "lines",
];

interface PaletteSectionCatalogOptions {
  searchQuery: string;
  matchesSearch: (item: PaletteItem) => boolean;
  visibility: PaletteSectionVisibility;
  actions: {
    structure: ReturnType<typeof usePaletteStructureActions>;
    rhythm: ReturnType<typeof usePaletteRhythmActions>;
    connections: ReturnType<typeof usePaletteConnectionActions>;
    markings: ReturnType<typeof usePaletteMarkingActions>;
    directions: ReturnType<typeof usePaletteDirectionActions>;
    text: ReturnType<typeof usePaletteTextActions>;
  };
  selectedEventMarkings: Record<string, unknown> | null;
  selectedNoteMarkings: {
    slideIn?: { type: string };
    slideOut?: { type: string };
  } | null;
  tieActive: boolean;
  slurActive: boolean;
  lvActive: boolean;
  getCurrentPageIndex?: () => number;
  onTextFrameCreated?: () => void;
  onOpenLyricsProperties?: () => void;
}

export function createPaletteSections({
  searchQuery,
  matchesSearch,
  visibility,
  actions,
  selectedEventMarkings,
  selectedNoteMarkings,
  tieActive,
  slurActive,
  lvActive,
  getCurrentPageIndex,
  onTextFrameCreated,
  onOpenLyricsProperties,
}: PaletteSectionCatalogOptions): PaletteSectionDefinition[] {
  return [
    ...createStructureSections({
      searchQuery,
      repeatsNavigationMatch: visibility.repeatsNavigation,
      matchesSearch,
      actions: actions.structure,
      handleNavigationMarker: actions.directions.handleNavigationMarker,
    }),
    ...createRhythmSections({ searchQuery, visibility, matchesSearch, actions: actions.rhythm }),
    ...createConnectionSections({
      visibility,
      actions: actions.connections,
      tieActive,
      slurActive,
      lvActive,
    }),
    ...createMarkingSections({
      searchQuery,
      visibility,
      matchesSearch,
      actions: actions.markings,
      selectedEventMarkings,
      selectedNoteMarkings,
    }),
    ...createDirectionSections({ visibility, matchesSearch, actions: actions.directions }),
    ...createTextSections({
      visibility,
      getCurrentPageIndex,
      onTextFrameCreated,
      onOpenLyricsProperties,
      actions: actions.text,
    }),
  ].sort((first, second) => DEFAULT_SECTION_ORDER.indexOf(first.id) - DEFAULT_SECTION_ORDER.indexOf(second.id));
}
