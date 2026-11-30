import { PaletteButton } from "@viritura/ui";
import type { BowDirection } from "@viritura/core";
import {
  ARTICULATION_ITEMS,
  BOW_DIRECTION_PALETTE_ITEMS,
  ORNAMENT_PALETTE_ITEMS,
  SMUFL,
  NonArpeggioIcon,
  gridStyle,
} from "../palette";
import type { PaletteSectionDefinition, PaletteSectionVisibility } from "./types";
import type { usePaletteMarkingActions } from "./usePaletteMarkingActions";

interface SelectedNoteMarkings {
  slideIn?: { type: string };
  slideOut?: { type: string };
}

interface MarkingSectionOptions {
  searchQuery: string;
  visibility: PaletteSectionVisibility;
  matchesSearch: (item: import("../palette").PaletteItem) => boolean;
  actions: ReturnType<typeof usePaletteMarkingActions>;
  selectedEventMarkings: Record<string, unknown> | null;
  selectedNoteMarkings: SelectedNoteMarkings | null;
}

export function createMarkingSections({
  searchQuery,
  visibility,
  matchesSearch,
  actions,
  selectedEventMarkings,
  selectedNoteMarkings,
}: MarkingSectionOptions): PaletteSectionDefinition[] {
  return [
    {
      id: "articulations",
      title: "Articulations",
      shortcut: "Shift+A",
      show: visibility.articulations || visibility.bowDirections,
      render: () => (
        <div style={gridStyle}>
          {ARTICULATION_ITEMS.filter(matchesSearch).map((item) => (
            <PaletteButton
              key={item.id}
              label={item.label}
              title={item.title}
              useBravura={item.useBravura}
              shortcut={item.shortcut}
              active={!!selectedEventMarkings?.[item.articulation]}
              onClick={actions.handleArticulation(item.articulation)}
            />
          ))}
          {BOW_DIRECTION_PALETTE_ITEMS.filter(matchesSearch).map((item) => (
            <PaletteButton
              key={item.id}
              label={item.label}
              title={item.title}
              useBravura={item.useBravura}
              active={(selectedEventMarkings?.bowDirection as BowDirection | undefined)?.direction === item.direction}
              onClick={actions.handleBowDirection(item.direction)}
            />
          ))}
        </div>
      ),
    },
    {
      id: "note-markings",
      title: "Notehead markings",
      show: visibility.noteMarkings,
      render: () => (
        <div style={gridStyle}>
          <PaletteButton
            label={SMUFL.brassScoop}
            title="Scoop"
            useBravura
            active={selectedNoteMarkings?.slideIn?.type === "scoop"}
            onClick={actions.handleNoteMarking({ key: "slideIn", type: "scoop" })}
          />
          <PaletteButton
            label={SMUFL.brassPlop}
            title="Plop"
            useBravura
            active={selectedNoteMarkings?.slideIn?.type === "plop"}
            onClick={actions.handleNoteMarking({ key: "slideIn", type: "plop" })}
          />
          <PaletteButton
            label={SMUFL.brassFallLipShort}
            title="Falloff"
            useBravura
            active={selectedNoteMarkings?.slideOut?.type === "falloff"}
            onClick={actions.handleNoteMarking({ key: "slideOut", type: "falloff" })}
          />
          <PaletteButton
            label={SMUFL.brassDoitShort}
            title="Doit"
            useBravura
            active={selectedNoteMarkings?.slideOut?.type === "doit"}
            onClick={actions.handleNoteMarking({ key: "slideOut", type: "doit" })}
          />
        </div>
      ),
    },
    {
      id: "ornaments",
      title: "Ornaments & arpeggios",
      shortcut: "Shift+E",
      show: visibility.ornaments || visibility.arpeggios,
      render: () => (
        <div style={gridStyle}>
          {visibility.ornaments &&
            ORNAMENT_PALETTE_ITEMS.map((item) => (
              <PaletteButton
                key={item.id}
                label={item.glyph}
                title={item.label}
                useBravura
                onClick={item.kind === "trill" ? actions.handleToggleTrill : actions.handleOrnament(item.ornament!)}
              />
            ))}
          {visibility.arpeggios && (
            <>
              <PaletteButton
                label={SMUFL.arpeggioUp}
                title="Upward arpeggio"
                useBravura
                onClick={actions.handleArpeggio("up")}
              />
              <PaletteButton
                label={SMUFL.arpeggioDown}
                title="Downward arpeggio"
                useBravura
                onClick={actions.handleArpeggio("down")}
              />
              <PaletteButton
                label={SMUFL.arpeggio}
                title="Arpeggio without arrow"
                useBravura
                onClick={actions.handleArpeggio("plain")}
              />
              <PaletteButton label="" title="Non-arpeggio bracket" onClick={actions.handleArpeggio("nonArpeggio")}>
                <NonArpeggioIcon />
              </PaletteButton>
            </>
          )}
        </div>
      ),
    },
    {
      id: "breath-fermata",
      title: "Breath & fermata",
      shortcut: "Shift+H",
      show: visibility.breath,
      render: () => (
        <div style={gridStyle}>
          <PaletteButton
            label={SMUFL.breathMarkComma}
            title="Comma breath mark"
            useBravura
            active={!!selectedEventMarkings?.breath}
            onClick={actions.handleBreathMark("comma")}
          />
          <PaletteButton
            label={SMUFL.breathMarkTick}
            title="Tick breath mark"
            useBravura
            onClick={actions.handleBreathMark("tick")}
          />
          <PaletteButton
            label={SMUFL.breathMarkUpbow}
            title="Upbow breath mark"
            useBravura
            onClick={actions.handleBreathMark("upbow")}
          />
          <PaletteButton
            label={SMUFL.breathMarkSalzedo}
            title="Salzedo breath mark"
            useBravura
            onClick={actions.handleBreathMark("salzedo")}
          />
          <PaletteButton
            label={SMUFL.fermataAbove}
            title="Fermata"
            useBravura
            onClick={actions.handleFermata("normal")}
          />
          <PaletteButton label="Local fermata" title="Local fermata" onClick={actions.handleLocalFermata} />
          <PaletteButton label={SMUFL.caesura} title="Caesura" useBravura onClick={actions.handleSetCaesura} />
        </div>
      ),
    },
    {
      id: "fingering",
      title: "Fingering",
      shortcut: "Shift+F",
      show: !searchQuery,
      render: () => (
        <div style={gridStyle}>
          <PaletteButton label="0" title="Fingering 0" onClick={actions.handleFingering(0)} />
          <PaletteButton label="1" title="Fingering 1" onClick={actions.handleFingering(1)} />
          <PaletteButton label="2" title="Fingering 2" onClick={actions.handleFingering(2)} />
          <PaletteButton label="3" title="Fingering 3" onClick={actions.handleFingering(3)} />
          <PaletteButton label="4" title="Fingering 4" onClick={actions.handleFingering(4)} />
          <PaletteButton label="5" title="Fingering 5" onClick={actions.handleFingering(5)} />
        </div>
      ),
    },
  ];
}
