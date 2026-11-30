import { PaletteButton } from "@viritura/ui";
import { CHORD_SYMBOL_LABEL_STYLE, EXPRESSION_LABEL_STYLE, REHEARSAL_BOX_STYLE, gridStyle } from "../palette";
import { LyricsButton } from "../lyrics/LyricsPanel";
import { PageTextFrameButton } from "../textFrames";
import type { PaletteSectionDefinition, PaletteSectionVisibility } from "./types";
import type { usePaletteTextActions } from "./usePaletteTextActions";

interface TextSectionOptions {
  visibility: PaletteSectionVisibility;
  getCurrentPageIndex?: () => number;
  onTextFrameCreated?: () => void;
  onOpenLyricsProperties?: () => void;
  actions: ReturnType<typeof usePaletteTextActions>;
}

export function createTextSections({
  visibility,
  getCurrentPageIndex,
  onTextFrameCreated,
  onOpenLyricsProperties,
  actions,
}: TextSectionOptions): PaletteSectionDefinition[] {
  return [
    {
      id: "text",
      title: "Text & tempo",
      show: visibility.text,
      render: () => (
        <div style={gridStyle}>
          <PaletteButton
            shape="wide"
            label="System text / tempo"
            title="System text / tempo"
            shortcut="Shift+T"
            onClick={actions.handleAddSystemInstruction}
          />
          <PaletteButton
            shape="wide"
            label="Staff text"
            title="Staff text"
            shortcut="Shift+X"
            onClick={actions.handleAddStaffText}
          />
          <PaletteButton shape="wide" title="Expression text" shortcut="Shift+D" onClick={actions.handleAddExpression}>
            <span style={EXPRESSION_LABEL_STYLE}>espress.</span>
          </PaletteButton>
          <PaletteButton shape="wide" title="Chord symbol" shortcut="Shift+K" onClick={actions.handleAddChordSymbol}>
            <span style={CHORD_SYMBOL_LABEL_STYLE}>CΔ⁷</span>
          </PaletteButton>
          <PaletteButton title="Rehearsal mark" onClick={actions.handleSetRehearsalMark}>
            <span style={REHEARSAL_BOX_STYLE}>A</span>
          </PaletteButton>
          <PageTextFrameButton getCurrentPageIndex={getCurrentPageIndex} onCreated={onTextFrameCreated} />
          <LyricsButton onOpenProperties={() => onOpenLyricsProperties?.()} />
        </div>
      ),
    },
  ];
}
