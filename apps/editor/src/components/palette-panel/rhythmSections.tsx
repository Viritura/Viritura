import { PaletteButton } from "@viritura/ui";
import { SMUFL, SingleNoteTremoloIcon, TUPLET_ITEMS, TwoNoteTremoloIcon, gridStyle } from "../palette";
import type { PaletteSectionDefinition, PaletteSectionVisibility } from "./types";
import type { usePaletteRhythmActions } from "./usePaletteRhythmActions";

interface RhythmSectionOptions {
  searchQuery: string;
  visibility: PaletteSectionVisibility;
  matchesSearch: (item: import("../palette").PaletteItem) => boolean;
  actions: ReturnType<typeof usePaletteRhythmActions>;
}

export function createRhythmSections({
  searchQuery,
  visibility,
  matchesSearch,
  actions,
}: RhythmSectionOptions): PaletteSectionDefinition[] {
  return [
    {
      id: "tuplets",
      title: "Tuplets",
      shortcut: "Shift+3",
      show: visibility.tuplets,
      render: () => (
        <div style={gridStyle}>
          {TUPLET_ITEMS.filter(matchesSearch).map((item) => (
            <PaletteButton
              key={item.id}
              label={item.label}
              title={item.title}
              shortcut={item.shortcut}
              onClick={actions.handleTuplet(item.tupletNumber, item.outerMultiple)}
            />
          ))}
          {!searchQuery && (
            <PaletteButton label="N:M" title="Custom tuplet ratio" onClick={actions.handleCustomTuplet} />
          )}
        </div>
      ),
    },
    {
      id: "tremolos",
      title: "Tremolos",
      shortcut: "Shift+R",
      show: visibility.tremolos,
      render: () => (
        <div style={gridStyle}>
          <PaletteButton title="Single-note tremolo, 1 slash" onClick={actions.handleTremolo(1)}>
            <SingleNoteTremoloIcon glyph={SMUFL.tremoloSingle1} />
          </PaletteButton>
          <PaletteButton title="Single-note tremolo, 2 slashes" onClick={actions.handleTremolo(2)}>
            <SingleNoteTremoloIcon glyph={SMUFL.tremoloSingle2} />
          </PaletteButton>
          <PaletteButton title="Single-note tremolo, 3 slashes" onClick={actions.handleTremolo(3)}>
            <SingleNoteTremoloIcon glyph={SMUFL.tremoloSingle3} />
          </PaletteButton>
          <PaletteButton label="" title="Two-note tremolo, 1 slash" onClick={actions.handleMultiNoteTremolo(1)}>
            <TwoNoteTremoloIcon slashes={1} />
          </PaletteButton>
          <PaletteButton label="" title="Two-note tremolo, 2 slashes" onClick={actions.handleMultiNoteTremolo(2)}>
            <TwoNoteTremoloIcon slashes={2} />
          </PaletteButton>
          <PaletteButton label="" title="Two-note tremolo, 3 slashes" onClick={actions.handleMultiNoteTremolo(3)}>
            <TwoNoteTremoloIcon slashes={3} />
          </PaletteButton>
        </div>
      ),
    },
  ];
}
