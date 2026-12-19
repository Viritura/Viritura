import { useState } from "react";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { patch, type Pitch, type Score } from "@viritura/core";
import { TooltipPrimitives } from "@viritura/ui";
import { ScoreReviewDialog } from "../../components/scoreComparison";

const pitches: Pitch["step"][] = ["C", "D", "E", "F", "G", "A", "B"];
const current: Score = {
  mnx: { version: 1 },
  metadata: { title: "Piano study" },
  global: { measures: Array.from({ length: 60 }, () => ({})) },
  parts: [
    {
      id: "piano",
      name: "Piano",
      measures: Array.from({ length: 60 }, (_, measureIndex) => ({
        sequences: [
          {
            content: Array.from({ length: 4 }, (_, beat) => ({
              type: "event",
              id: `m${measureIndex}e${beat}`,
              duration: { base: "quarter" },
              notes: [
                {
                  id: `m${measureIndex}n${beat}`,
                  pitch: { step: pitches[(measureIndex + beat) % pitches.length]!, octave: 4 },
                },
              ],
            })),
          },
        ],
      })),
    },
  ],
};

function pitchChange(measureIndex: number) {
  return patch.setNotePitch(
    { sequencePath: { partId: "piano", measureIndex, voice: 0 }, eventId: `m${measureIndex}e1` },
    `m${measureIndex}n1`,
    { step: "C", octave: 5 },
  );
}

function ReviewStory({ metadataOnly = false }: { metadataOnly?: boolean }) {
  const [decision, setDecision] = useState<"Accepted" | "Rejected" | null>(null);
  if (decision) return <p role="status">{decision}</p>;
  return (
    <ScoreReviewDialog
      title="Review proposed score changes"
      summary={metadataOnly ? "Rename the score to Étude in C" : "Raise one note in measures 16 and 42"}
      change={
        metadataOnly
          ? { current, proposed: { ...current, metadata: { title: "Étude in C" } } }
          : { current, patches: [pitchChange(15), pitchChange(41)] }
      }
      onAccept={() => setDecision("Accepted")}
      onReject={() => setDecision("Rejected")}
    />
  );
}

const meta = {
  title: "App/Score Proposal Review",
  component: ReviewStory,
  parameters: { layout: "fullscreen" },
  decorators: [
    (Story) => (
      <TooltipPrimitives.Provider>
        <Story />
      </TooltipPrimitives.Provider>
    ),
  ],
} satisfies Meta<typeof ReviewStory>;
export default meta;
type Story = StoryObj<typeof meta>;

export const AffectedExcerpts: Story = {};
export const ScoreInformation: Story = { args: { metadataOnly: true } };
