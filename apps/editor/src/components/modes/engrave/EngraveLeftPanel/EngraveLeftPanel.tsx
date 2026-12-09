import { useState } from "react";
import { Landmark, LayoutPanelTop, SlidersHorizontal } from "lucide-react";
import { PanelScrollArea, Tabs } from "@viritura/ui";
import type { Score, SlurShape } from "@viritura/core";
import { NotationInspector } from "../../../NotationInspector";
import { useSelection } from "../../../../store/selectionStore";
import { layoutProfileScope } from "../../../../engraveStyle";
import { InstrumentNameDisplayControl } from "../../../parts/InstrumentNameDisplayControl";
import {
  instrumentNameDisplayLayoutIds,
  type InstrumentNameDisplaySettings,
} from "../../../parts/instrumentNameDisplay";
import { HouseStyleMode, LayoutStylePanel, useStyleEditorStore } from "../StyleEditor";
import { SlurPropertiesPanel } from "../SlurPropertiesPanel";
import styles from "./EngraveLeftPanel.module.css";
import { BreakManagement } from "./BreakManagement";
import { AutoHideEmptyStavesControl } from "./AutoHideEmptyStavesControl";
import type { AutoHideEmptyStavesChange } from "../../../../score/ScoreMutations";

interface EngraveSlurEditor {
  id: string | null;
  shape: SlurShape | null;
  onChange: (shape: SlurShape) => void;
  onReset: () => void;
  onDeselect: () => void;
}

interface EngraveLeftPanelProps {
  score: Score | null;
  activeScoreIndex: number;
  /** `null` removes the layout's override so it follows the house style. */
  onInstrumentNameDisplayChange: (settings: InstrumentNameDisplaySettings | null) => void;
  onAutoHideEmptyPartsChange: (change: AutoHideEmptyStavesChange) => void;
  selectedBreakKind: "system" | "page" | null;
  selectedAfterMeasureNumber?: number;
  hasLayoutOverrides: boolean;
  onRemoveSelectedBreak: () => void;
  onResetAll: () => void;
  /** Engrave keeps slur selection outside the shared selection store. */
  slur?: EngraveSlurEditor;
}

const TABS = [
  { id: "house", label: "House style", icon: <Landmark size={14} /> },
  { id: "layout", label: "Layout", icon: <LayoutPanelTop size={14} /> },
  { id: "selection", label: "Selection", icon: <SlidersHorizontal size={14} /> },
];

function useSelectionTabChoice(
  selection: ReturnType<typeof useSelection>,
  slurId: string | null,
  layoutRequest: number,
) {
  const [choice, setChoice] = useState({ selection, slurId, layoutRequest });
  if (choice.layoutRequest !== layoutRequest) {
    setChoice({ selection, slurId, layoutRequest });
  }
  return {
    isCurrent: choice.layoutRequest !== layoutRequest || (choice.selection === selection && choice.slurId === slurId),
    remember: () => setChoice({ selection, slurId, layoutRequest }),
  };
}

export function EngraveLeftPanel({
  score,
  activeScoreIndex,
  onInstrumentNameDisplayChange,
  onAutoHideEmptyPartsChange,
  selectedBreakKind,
  selectedAfterMeasureNumber,
  hasLayoutOverrides,
  onRemoveSelectedBreak,
  onResetAll,
  slur,
}: EngraveLeftPanelProps) {
  const selection = useSelection();
  const tab = useStyleEditorStore((state) => state.tab);
  const layoutRequest = useStyleEditorStore((state) => state.layoutRequest);
  const openLayout = useStyleEditorStore((state) => state.openLayout);
  const openSelection = useStyleEditorStore((state) => state.openSelection);
  const openHouse = useStyleEditorStore((state) => state.openHouse);
  const slurId = slur?.shape ? slur.id : null;
  // A new selection shows its properties until the user picks a tab again.
  const choice = useSelectionTabChoice(selection, slurId, layoutRequest);
  const selectedScore = score?.scores?.[activeScoreIndex];
  const hasSelection = selection.kind !== "none" || slurId !== null;
  // House style edits are project-wide, so selecting in the score does not interrupt them.
  const activeTab = tab !== "house" && hasSelection && !choice.isCurrent ? "selection" : tab;
  const selectedLayoutIds = selectedScore ? instrumentNameDisplayLayoutIds(selectedScore) : new Set<string>();
  const selectedLayout = score?.layouts?.find((layout) => selectedLayoutIds.has(layout.id));

  const systems = selectedScore && score && (
    <div className={styles.systems}>
      <BreakManagement
        selectedBreakKind={selectedBreakKind}
        selectedAfterMeasureNumber={selectedAfterMeasureNumber}
        hasLayoutOverrides={hasLayoutOverrides}
        onRemoveSelectedBreak={onRemoveSelectedBreak}
        onResetAll={onResetAll}
      />
      <AutoHideEmptyStavesControl score={score} scoreIndex={activeScoreIndex} onChange={onAutoHideEmptyPartsChange} />
    </div>
  );

  return (
    <aside className={styles.root} data-testid="engrave-left-panel">
      <Tabs
        tabs={TABS}
        activeTab={activeTab}
        onTabChange={(id) => {
          choice.remember();
          if (id === "selection") openSelection();
          else if (id === "house") {
            if (tab !== "house")
              openHouse(score && selectedScore ? layoutProfileScope(score, activeScoreIndex) : undefined);
          } else openLayout();
        }}
        variant="panel"
      >
        {activeTab === "house" &&
          (score ? (
            <HouseStyleMode score={score} scoreIndex={activeScoreIndex} />
          ) : (
            <p className={styles.empty}>Open a score to adjust its house style.</p>
          ))}
        {activeTab === "layout" && (
          <PanelScrollArea>
            {score && selectedScore ? (
              <LayoutStylePanel
                score={score}
                scoreIndex={activeScoreIndex}
                systems={systems}
                instrumentLabels={
                  selectedLayout && (
                    <InstrumentNameDisplayControl
                      document={score}
                      scoreIndex={activeScoreIndex}
                      onChange={onInstrumentNameDisplayChange}
                    />
                  )
                }
              />
            ) : (
              <p className={styles.empty}>Open a score to adjust its layout.</p>
            )}
          </PanelScrollArea>
        )}
        {activeTab === "selection" &&
          (slur && slurId ? (
            <SlurPropertiesPanel
              slurElementId={slurId}
              shape={slur.shape}
              onChange={slur.onChange}
              onReset={slur.onReset}
              onDeselect={slur.onDeselect}
            />
          ) : (
            <NotationInspector />
          ))}
      </Tabs>
    </aside>
  );
}
