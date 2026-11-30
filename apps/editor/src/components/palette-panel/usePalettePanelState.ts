import { useCallback, useState } from "react";
import { PointerSensor, KeyboardSensor, useSensor, useSensors } from "@dnd-kit/core";
import { sortableKeyboardCoordinates } from "@dnd-kit/sortable";
import {
  ARTICULATION_ITEMS,
  BOW_DIRECTION_PALETTE_ITEMS,
  DYNAMIC_ITEMS,
  MEASURE_REPEAT_PALETTE_ITEMS,
  TUPLET_ITEMS,
  type PaletteItem,
} from "../palette";
import { JUMP_LABELS } from "../../commands/navigationMarkers";
import type { PaletteSectionVisibility } from "./types";

const ORDER_KEY = "viritura.palettes.order.v1";
const OPEN_KEY = "viritura.palettes.open.v1";

export function usePalettePanelState() {
  const [searchQuery, setSearchQuery] = useState("");
  const searchLower = searchQuery.toLowerCase();
  const matchesSearch = useCallback(
    (item: PaletteItem) =>
      !searchQuery || item.title.toLowerCase().includes(searchLower) || item.id.toLowerCase().includes(searchLower),
    [searchLower, searchQuery],
  );
  const [paletteOrder, setPaletteOrderState] = useState<string[]>(() => {
    if (typeof window === "undefined") return [];
    try {
      const raw = window.localStorage.getItem(ORDER_KEY);
      if (!raw) return [];
      const parsed: unknown = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed.filter((item): item is string => typeof item === "string") : [];
    } catch {
      return [];
    }
  });
  const setPaletteOrder = useCallback((next: string[]) => {
    setPaletteOrderState(next);
    if (typeof window !== "undefined") {
      try {
        window.localStorage.setItem(ORDER_KEY, JSON.stringify(next));
      } catch {
        /* ignore */
      }
    }
  }, []);
  const [openMap, setOpenMapState] = useState<Record<string, boolean>>(() => {
    if (typeof window === "undefined") return {};
    try {
      const raw = window.localStorage.getItem(OPEN_KEY);
      if (!raw) return {};
      const parsed: unknown = JSON.parse(raw);
      return parsed && typeof parsed === "object" ? (parsed as Record<string, boolean>) : {};
    } catch {
      return {};
    }
  });
  const setOpenMap = useCallback((next: Record<string, boolean>) => {
    setOpenMapState(next);
    if (typeof window !== "undefined") {
      try {
        window.localStorage.setItem(OPEN_KEY, JSON.stringify(next));
      } catch {
        /* ignore */
      }
    }
  }, []);
  const [dismissedOpenRequests, setDismissedOpenRequests] = useState<Record<string, number>>({});
  const dndSensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  const visibility: PaletteSectionVisibility = {
    articulations: ARTICULATION_ITEMS.some(matchesSearch),
    bowDirections: BOW_DIRECTION_PALETTE_ITEMS.some(matchesSearch),
    noteMarkings: !searchQuery || "scoop plop falloff doit notehead markings note markings".includes(searchLower),
    dynamics: DYNAMIC_ITEMS.some(matchesSearch),
    breath: !searchQuery || "breath comma tick caesura fermata".includes(searchLower),
    tuplets: TUPLET_ITEMS.some(matchesSearch),
    ornaments: !searchQuery || "trill turn mordent inverted delayed schleifer ornament".includes(searchLower),
    arpeggios: !searchQuery || "arpeggio up down plain no arrow".includes(searchLower),
    tremolos: !searchQuery || "tremolo slash single".includes(searchLower),
    text:
      !searchQuery ||
      "tempo bpm chord symbol harmony rehearsal mark staff system expression text frame page measure event lyrics lyric words syllables verses language translation".includes(
        searchLower,
      ),
    lines:
      !searchQuery ||
      "octaves ottava 8va 8vb 15ma 15mb 22ma 22mb pedals sustain sostenuto una corda lines".includes(searchLower),
    connections: !searchQuery || "connections ties slurs laissez vibrer glissando portamento".includes(searchLower),
    repeatsNavigation:
      MEASURE_REPEAT_PALETTE_ITEMS.some(matchesSearch) ||
      !searchQuery ||
      "repeat navigation segno coda fine ending volta da capo dal segno".includes(searchLower) ||
      Object.values(JUMP_LABELS).some((label) => label.toLowerCase().includes(searchLower)),
  };

  return {
    searchQuery,
    setSearchQuery,
    matchesSearch,
    visibility,
    paletteOrder,
    setPaletteOrder,
    openMap,
    setOpenMap,
    dismissedOpenRequests,
    setDismissedOpenRequests,
    dndSensors,
  };
}
