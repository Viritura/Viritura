import { useEffect, useState } from "react";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { DEFAULT_PART_PAGE_SETUP, type Score } from "@viritura/core";
import { PanelScrollArea, Select } from "@viritura/ui";
import { LayoutStylePanel } from "../../../components/modes/engrave/StyleEditor";
import { DocumentProvider, useDocumentStore, useDocumentStoreApi } from "../../../store/DocumentContext";

const SCORE: Score = {
  mnx: { version: 1 },
  global: { measures: [{}] },
  parts: [{ id: "p", name: "Flute", measures: [{ sequences: [] }] }],
  scores: [
    { name: "Full score", pageSetupRole: "score" },
    { name: "Flute 1", pageSetupRole: "part" },
    { name: "Flute 2", pageSetupRole: "part" },
  ],
  pageSetupDefaults: {
    part: {
      ...DEFAULT_PART_PAGE_SETUP,
      width: 215.9,
      height: 279.4,
      pageTurns: { enabled: true, preset: "professional" },
    },
  },
};

function PartTitlePageLayout() {
  const [index, setIndex] = useState(1);
  const store = useDocumentStoreApi();
  const score = useDocumentStore((state) => state.workingScore ?? state.score);
  useEffect(() => store.getState().loadScore(SCORE), [store]);
  return (
    <div>
      <Select
        aria-label="Score or part"
        value={String(index)}
        options={SCORE.scores!.map((definition, index) => ({
          value: String(index),
          label: definition.name!,
        }))}
        onValueChange={(value) => setIndex(Number(value))}
      />
      <div style={{ width: 360, height: 600, display: "flex", flexDirection: "column" }}>
        <PanelScrollArea>
          {score && <LayoutStylePanel score={score} scoreIndex={index} systems={null} />}
        </PanelScrollArea>
      </div>
      <p>Open Page turns to let the planner decide, require a title page, or exclude one for the selected part.</p>
      <p>Always and Never replan page turns with that title-page constraint.</p>
      <p>Changing this choice does not add geometry or break overrides. Switch parts to compare their settings.</p>
      <pre>{JSON.stringify(score?.scores?.[index]?.pageSetup ?? {}, null, 2)}</pre>
    </div>
  );
}

function TitlePageStory() {
  return (
    <DocumentProvider>
      <PartTitlePageLayout />
    </DocumentProvider>
  );
}

const meta: Meta<typeof TitlePageStory> = {
  title: "App/Engrave Mode/Part Title Page",
  component: TitlePageStory,
};
export default meta;
export const PerPartOverride: StoryObj<typeof meta> = {};
