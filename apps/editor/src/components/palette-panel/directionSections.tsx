import { PaletteButton } from "@viritura/ui";
import { DYNAMIC_ITEMS, SMUFL, gridStyle } from "../palette";
import type { PaletteSectionDefinition, PaletteSectionVisibility } from "./types";
import type { usePaletteDirectionActions } from "./usePaletteDirectionActions";

interface DirectionSectionOptions {
  visibility: PaletteSectionVisibility;
  matchesSearch: (item: import("../palette").PaletteItem) => boolean;
  actions: ReturnType<typeof usePaletteDirectionActions>;
}

export function createDirectionSections({
  visibility,
  matchesSearch,
  actions,
}: DirectionSectionOptions): PaletteSectionDefinition[] {
  return [
    {
      id: "dynamics",
      title: "Dynamics",
      shortcut: "Shift+D",
      show: visibility.dynamics,
      render: () => (
        <div style={gridStyle}>
          {DYNAMIC_ITEMS.filter(matchesSearch).map((item) => (
            <PaletteButton
              key={item.id}
              label={item.label}
              title={item.title}
              useBravura={item.useBravura}
              onClick={actions.handleDynamic(item.value)}
            />
          ))}
          <PaletteButton
            label={SMUFL.hairpinCrescendo}
            title="Crescendo hairpin"
            useBravura
            onClick={actions.handleHairpin("crescendo")}
          />
          <PaletteButton
            label={SMUFL.hairpinDecrescendo}
            title="Decrescendo hairpin"
            useBravura
            onClick={actions.handleHairpin("decrescendo")}
          />
        </div>
      ),
    },
    {
      id: "lines",
      title: "Octaves & pedals",
      show: visibility.lines,
      render: () => (
        <div style={gridStyle}>
          <PaletteButton label={SMUFL.ottavaAlta} title="8va above" useBravura onClick={actions.handleAddOttava(1)} />
          <PaletteButton
            label={SMUFL.ottavaBassaVb}
            title="8vb below"
            useBravura
            onClick={actions.handleAddOttava(-1)}
          />
          <PaletteButton
            label={SMUFL.quindicesima}
            title="15ma above"
            useBravura
            onClick={actions.handleAddOttava(2)}
          />
          <PaletteButton
            label={SMUFL.quindicesimaBassMb}
            title="15mb below"
            useBravura
            onClick={actions.handleAddOttava(-2)}
          />
          <PaletteButton
            label={SMUFL.ventiduesima}
            title="22ma above"
            useBravura
            onClick={actions.handleAddOttava(3)}
          />
          <PaletteButton
            label={SMUFL.ventiduesimaBassMb}
            title="22mb below"
            useBravura
            onClick={actions.handleAddOttava(-3)}
          />
          <PaletteButton
            label={SMUFL.pedalPed}
            title="Sustain pedal"
            useBravura
            onClick={actions.handleAddPedal("sustain")}
          />
          <PaletteButton
            label={SMUFL.pedalSost}
            title="Sostenuto pedal"
            useBravura
            onClick={actions.handleAddPedal("sostenuto")}
          />
          <PaletteButton label="u.c." title="Una corda pedal" onClick={actions.handleAddPedal("una-corda")} />
        </div>
      ),
    },
  ];
}
