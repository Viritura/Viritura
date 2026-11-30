import { CenteredGlyph, PaletteButton } from "@viritura/ui";
import {
  BARLINE_PALETTE_ITEMS,
  CLEF_PALETTE_ITEMS,
  KEY_SIG_PALETTE_ITEMS,
  MEASURE_REPEAT_PALETTE_ITEMS,
  SMUFL,
  TIME_SIG_PALETTE_ITEMS,
  BarlineGlyph,
  ClefGlyph,
  KeySigGlyph,
  TimeSigGlyph,
  gridStyle,
  ATONAL_LABEL_STYLE,
  CUSTOM_TIME_SIGNATURE_STYLE,
  TIME_SIGNATURE_SYMBOL_STYLE,
} from "../palette";
import { ENDING_PRESETS } from "../../commands/signatureCommands";
import { JUMP_LABELS } from "../../commands/navigationMarkers";
import type { PaletteSectionDefinition } from "./types";
import type { usePaletteStructureActions } from "./usePaletteStructureActions";
import type { usePaletteDirectionActions } from "./usePaletteDirectionActions";

type StructureActions = ReturnType<typeof usePaletteStructureActions>;
type NavigationAction = ReturnType<typeof usePaletteDirectionActions>["handleNavigationMarker"];

interface StructureSectionOptions {
  searchQuery: string;
  repeatsNavigationMatch: boolean;
  matchesSearch: (item: import("../palette").PaletteItem) => boolean;
  actions: StructureActions;
  handleNavigationMarker: NavigationAction;
}

export function createStructureSections({
  searchQuery,
  repeatsNavigationMatch,
  matchesSearch,
  actions,
  handleNavigationMarker,
}: StructureSectionOptions): PaletteSectionDefinition[] {
  return [
    {
      id: "clef",
      title: "Clef",
      shortcut: "Shift+C",
      show: !searchQuery,
      render: () => (
        <div style={gridStyle}>
          {CLEF_PALETTE_ITEMS.map((item) => (
            <PaletteButton
              shape="tall"
              key={item.id}
              title={item.label}
              onClick={() => actions.handleSetClef(item.clef)}
            >
              <ClefGlyph
                sign={item.clef.sign}
                staffPosition={item.clef.staffPosition}
                octave={item.clef.octave}
                glyphOverride={item.clef.glyph}
              />
            </PaletteButton>
          ))}
        </div>
      ),
    },
    {
      id: "keysig",
      title: "Key signature",
      shortcut: "Shift+5",
      show: !searchQuery,
      render: () => (
        <div style={gridStyle}>
          {KEY_SIG_PALETTE_ITEMS.map((item) => (
            <PaletteButton
              shape="tall"
              key={item.id}
              title={item.label}
              onClick={() =>
                actions.handleSetKeySignature({
                  fifths: item.keySig.fifths,
                  ...(item.keySig.atonal ? { atonal: true } : {}),
                })
              }
            >
              {item.keySig.atonal ? (
                <span style={ATONAL_LABEL_STYLE}>atonal</span>
              ) : (
                <KeySigGlyph fifths={item.keySig.fifths} />
              )}
            </PaletteButton>
          ))}
        </div>
      ),
    },
    {
      id: "timesig",
      title: "Time signature",
      shortcut: "Shift+4",
      show: !searchQuery,
      render: () => (
        <div style={gridStyle}>
          {TIME_SIG_PALETTE_ITEMS.map((item) => {
            const symbolicGlyph =
              item.time.display === "common"
                ? SMUFL.timeSigCommon
                : item.time.display === "cut"
                  ? SMUFL.timeSigCut
                  : item.time.display === "senzaMisura"
                    ? SMUFL.timeSigOpenPenderecki
                    : null;
            return (
              <PaletteButton
                shape="tall"
                key={item.id}
                title={item.label}
                onClick={() => actions.handleSetTimeSignature(item.time)}
              >
                {symbolicGlyph !== null ? (
                  <span style={TIME_SIGNATURE_SYMBOL_STYLE}>
                    <CenteredGlyph>{symbolicGlyph}</CenteredGlyph>
                  </span>
                ) : (
                  <TimeSigGlyph count={item.time.count} unit={item.time.unit} />
                )}
              </PaletteButton>
            );
          })}
          <PaletteButton shape="tall" title="Custom time signature" onClick={actions.handleCustomTimeSignature}>
            <span style={CUSTOM_TIME_SIGNATURE_STYLE}>n/d</span>
          </PaletteButton>
        </div>
      ),
    },
    {
      id: "barline",
      title: "Bars",
      shortcut: "Shift+B",
      show: !searchQuery,
      render: () => (
        <div style={gridStyle}>
          {BARLINE_PALETTE_ITEMS.map((item) => (
            <PaletteButton
              shape="tall"
              key={item.id}
              title={item.label}
              onClick={() => actions.handleSetBarline(item.barline)}
            >
              <BarlineGlyph glyph={item.glyph} />
            </PaletteButton>
          ))}
          <PaletteButton shape="wide" label="Add bars" title="Add bars" onClick={actions.handleAddBars} />
        </div>
      ),
    },
    {
      id: "repeats-navigation",
      title: "Repeats & navigation",
      shortcut: "Shift+R",
      show: repeatsNavigationMatch,
      render: () => (
        <div style={gridStyle}>
          <PaletteButton
            label={SMUFL.repeatLeft}
            title="Repeat start"
            useBravura
            onClick={() => actions.handleSetRepeatStart({})}
          />
          <PaletteButton
            label={SMUFL.repeatRight}
            title="Repeat end"
            useBravura
            onClick={() => actions.handleSetRepeatEnd({})}
          />
          <PaletteButton
            label={SMUFL.repeatRightLeft}
            title="Repeat both"
            useBravura
            onClick={actions.handleSetRepeatBoth}
          />
          {MEASURE_REPEAT_PALETTE_ITEMS.filter(matchesSearch).map((item) => (
            <PaletteButton
              key={item.id}
              label={item.label}
              title={item.title}
              useBravura
              onClick={() => actions.handleToggleMeasureRepeat(item.number)}
            />
          ))}
          <PaletteButton
            label={SMUFL.segno}
            title="Segno"
            useBravura
            onClick={handleNavigationMarker({ kind: "segno" })}
          />
          <PaletteButton
            label={SMUFL.coda}
            title="Coda"
            useBravura
            onClick={handleNavigationMarker({ kind: "coda" })}
          />
          <PaletteButton shape="wide" label="Fine" title="Fine" onClick={handleNavigationMarker({ kind: "fine" })} />
          {(Object.keys(JUMP_LABELS) as Array<keyof typeof JUMP_LABELS>).map((type) => (
            <PaletteButton
              key={type}
              shape="wide"
              label={JUMP_LABELS[type]}
              title={JUMP_LABELS[type]}
              onClick={handleNavigationMarker({ kind: "jump", type })}
            />
          ))}
          {ENDING_PRESETS.map((preset) => (
            <PaletteButton
              shape="wide"
              key={preset.label}
              label={preset.label}
              title={preset.label}
              onClick={() => actions.handleSetEnding(preset.ending)}
            />
          ))}
        </div>
      ),
    },
  ];
}
