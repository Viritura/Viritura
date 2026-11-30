import { PaletteButton } from "@viritura/ui";
import { GlissandoIcon, LaissezVibrerIcon, SlurIcon, TieIcon, gridStyle } from "../palette";
import type { PaletteSectionDefinition, PaletteSectionVisibility } from "./types";
import type { usePaletteConnectionActions } from "./usePaletteConnectionActions";

interface ConnectionSectionOptions {
  visibility: PaletteSectionVisibility;
  actions: ReturnType<typeof usePaletteConnectionActions>;
  tieActive: boolean;
  slurActive: boolean;
  lvActive: boolean;
}

export function createConnectionSections({
  visibility,
  actions,
  tieActive,
  slurActive,
  lvActive,
}: ConnectionSectionOptions): PaletteSectionDefinition[] {
  return [
    {
      id: "ties-slurs",
      title: "Connections",
      show: visibility.connections,
      render: () => (
        <div style={gridStyle}>
          <PaletteButton title="Tie" shortcut="T" active={tieActive} onClick={actions.handleTieClick}>
            <TieIcon />
          </PaletteButton>
          <PaletteButton title="Slur" shortcut="S" active={slurActive} onClick={actions.handleSlurClick}>
            <SlurIcon />
          </PaletteButton>
          <PaletteButton title="Laissez vibrer tie" shortcut="T" active={lvActive} onClick={actions.handleLvTie}>
            <LaissezVibrerIcon />
          </PaletteButton>
          <PaletteButton title="Glissando" onClick={() => actions.handleGlissandoClick("glissando")}>
            <GlissandoIcon wavy />
          </PaletteButton>
          <PaletteButton title="Portamento" onClick={() => actions.handleGlissandoClick("portamento")}>
            <GlissandoIcon />
          </PaletteButton>
        </div>
      ),
    },
  ];
}
