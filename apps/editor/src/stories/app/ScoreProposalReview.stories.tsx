import { useState } from "react";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { patch, type Pitch, type Score } from "@viritura/core";
import { parseMnx } from "@viritura/format";
import { TooltipPrimitives } from "@viritura/ui";
import beethovenFinaleMnx from "../../../../../mnx/scores/beethoven-5-finale.mnx?raw";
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

const BEAM_MEASURES = 16;
const BROKEN_BEAM_MEASURE = 8;
const beamScore: Score = {
  mnx: { version: 1 },
  global: {
    measures: Array.from({ length: BEAM_MEASURES }, (_, index) => (index === 0 ? { time: { count: 4, unit: 4 } } : {})),
  },
  parts: [
    {
      id: "piano",
      name: "Piano",
      measures: Array.from({ length: BEAM_MEASURES }, (_, measureIndex) => {
        const id = (index: number) => `m${measureIndex}beam${index}`;
        return {
          ...(measureIndex === 0 ? { clefs: [{ clef: { sign: "G" as const, staffPosition: -2 } }] } : {}),
          sequences: [
            {
              content: Array.from({ length: 8 }, (_, index) => ({
                type: "event" as const,
                id: id(index),
                duration: { base: "eighth" as const },
                notes: [
                  {
                    id: `m${measureIndex}note${index}`,
                    pitch: { step: pitches[(measureIndex + index) % 5]!, octave: 4 },
                  },
                ],
              })),
            },
          ],
          beams: [{ events: [0, 1, 2, 3].map(id) }, { events: [4, 5, 6, 7].map(id) }],
        };
      }),
    },
  ],
};

/** Break the first beam of each listed measure at beat 2, as a beam-boundary fix does. */
function breakBeams(measures: readonly number[]): Score {
  const score = structuredClone(beamScore);
  for (const measure of measures) {
    const event = (index: number) => `m${measure}beam${index}`;
    score.parts[0]!.measures[measure]!.beams!.splice(
      0,
      1,
      { events: [0, 1].map(event) },
      { events: [2, 3].map(event) },
    );
  }
  return score;
}

const splitBeamScore = breakBeams([BROKEN_BEAM_MEASURE]);

/** The first four eighth notes of a measure's first voice, which the engine beams automatically. */
function eighthRun(measure: Score["parts"][number]["measures"][number]): string[] {
  return (measure.sequences?.[0]?.content ?? [])
    .flatMap((item) =>
      item.type === "event" && item.duration?.base === "eighth" && item.notes?.length ? [item.id] : [],
    )
    .filter((id): id is string => id !== undefined)
    .slice(0, 4);
}

/**
 * Orchestral fix-all case: author beam breaks at the half-beat in the first
 * automatically beamed eighth runs of both violin parts, as beam-boundary
 * fixes do, so the review frames a few measures of two staves in a tall,
 * titled system.
 */
function orchestralFixAll() {
  const current = parseMnx(JSON.parse(beethovenFinaleMnx));
  const proposed = structuredClone(current);
  const fixed = new Set<number>();
  const violins = proposed.parts.filter((part) => /^viol/i.test(part.name ?? "") && !/cello/i.test(part.name ?? ""));
  for (const part of violins.slice(0, 2)) {
    let count = 0;
    part.measures.forEach((measure, measureIndex) => {
      const run = eighthRun(measure);
      if (run.length < 4 || measure.beams?.length || count >= 2) return;
      measure.beams = [{ events: run.slice(0, 2) }, { events: run.slice(2, 4) }];
      fixed.add(measureIndex + 1);
      count++;
    });
  }
  return {
    current,
    proposed,
    summary: `Fix all rhythm/beam-boundary issues in the violins, measures ${[...fixed].sort((a, b) => a - b).join(", ")}`,
  };
}
const orchestra = orchestralFixAll();
const fixAllScore = breakBeams([2, 3, 5, 12]);

function ReviewStory({
  variant = "pitch",
  acceptDisabledReason,
}: {
  variant?: "pitch" | "metadata" | "beam" | "fixAll" | "orchestra";
  acceptDisabledReason?: string;
}) {
  const [decision, setDecision] = useState<"Accepted" | "Rejected" | null>(null);
  if (decision) return <p role="status">{decision}</p>;
  const change =
    variant === "orchestra"
      ? orchestra
      : variant === "beam" || variant === "fixAll"
        ? { current: beamScore, proposed: variant === "beam" ? splitBeamScore : fixAllScore }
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
          beam: "Break the first beam of measure 9 at beat 2",
          fixAll: "Fix all rhythm/beam-boundary issues in measures 3, 4, 6 and 13",
          orchestra: orchestra.summary,
          metadata: "Rename the score to Étude in C",
          pitch: "Raise one note in measures 16 and 42",
        }[variant]
      }
      change={change}
      acceptDisabledReason={acceptDisabledReason}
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
export const BeamFixAll: Story = { args: { variant: "fixAll" } };
export const OrchestralFixAll: Story = { args: { variant: "orchestra" } };
export const StaleProposal: Story = {
  args: {
    variant: "beam",
    acceptDisabledReason: "The score changed after this fix was proposed. Run the check again to refresh it.",
  },
};
