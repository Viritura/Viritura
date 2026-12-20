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

const beamScore: Score = {
  mnx: { version: 1 },
  global: { measures: [{ time: { count: 4, unit: 4 } }] },
  parts: [
    {
      id: "piano",
      name: "Piano",
      measures: [
        {
          clefs: [{ clef: { sign: "G", staffPosition: -2 } }],
          sequences: [
            {
              content: Array.from({ length: 8 }, (_, index) => ({
                type: "event",
                id: `beam${index}`,
                duration: { base: "eighth" },
                notes: [{ id: `note${index}`, pitch: { step: pitches[index % 4]!, octave: 4 } }],
              })),
            },
          ],
          beams: [{ events: ["beam0", "beam1", "beam2", "beam3"] }, { events: ["beam4", "beam5", "beam6", "beam7"] }],
        },
      ],
    },
  ],
};

const splitBeamScore = structuredClone(beamScore);
splitBeamScore.parts[0]!.measures[0]!.beams!.splice(
  0,
  1,
  { events: ["beam0", "beam1"] },
  { events: ["beam2", "beam3"] },
);

function ReviewStory({ variant = "pitch" }: { variant?: "pitch" | "metadata" | "beam" }) {
  const [decision, setDecision] = useState<"Accepted" | "Rejected" | null>(null);
  if (decision) return <p role="status">{decision}</p>;
  const change =
    variant === "beam"
      ? {
          current: beamScore,
          proposed: splitBeamScore,
        }
      : variant === "metadata"
        ? {
            current,
            proposed: { ...current, metadata: { title: "Étude in C" } },
          }
        : { current, patches: [pitchChange(15), pitchChange(41)] };
  return (
    <ScoreReviewDialog
      title="Review proposed score changes"
      summary={
        {
          beam: "Break the first beam at beat 2",
          metadata: "Rename the score to Étude in C",
          pitch: "Raise one note in measures 16 and 42",
        }[variant]
      }
      change={change}
      onAccept={() => setDecision("Accepted")}
      onReject={() => setDecision("Rejected")}
    />
  );
}

const meta: Meta<typeof ReviewStory> = {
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
};
export default meta;
type Story = StoryObj<typeof meta>;

export const AffectedExcerpts: Story = {};
export const ScoreInformation: Story = { args: { variant: "metadata" } };
export const BeamBreak: Story = { args: { variant: "beam" } };
