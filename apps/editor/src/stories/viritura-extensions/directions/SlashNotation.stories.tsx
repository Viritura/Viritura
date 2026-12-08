import type { Meta, StoryObj } from "@storybook/react-vite";
import { assertRawScore } from "@viritura/format";
import { ScorePreview } from "../../storyFixtures/ScorePreview";

const meta: Meta = {
  title: "Viritura Extensions/Expressions & Labels/Slash Notation",
  component: ScorePreview,
};
export default meta;

function fixture(mode: "free" | "rhythm"): string {
  const score = {
    mnx: { version: 1 },
    global: {
      measures: [
        {
          time: { count: 4, unit: 4 },
          _x: {
            viritura: {
              chordSymbols: [{ position: { fraction: [0, 1] }, rawText: "C7" }],
            },
          },
        },
      ],
    },
    parts: [
      {
        id: "guitar",
        name: "Guitar",
        _x: { viritura: { instrumentId: "pluck.guitar", midiProgram: 24 } },
        measures: [
          {
            sequences: [
              {
                content: [1, 4, 7, 2].map((octave, index) => ({
                  id: `slash${index}`,
                  duration: { base: "quarter" },
                  notes: [
                    {
                      pitch: { step: "C", octave, alter: 1 },
                      notehead: {
                        shape: "slash",
                        _x: { viritura: { slashNotation: mode } },
                      },
                    },
                  ],
                })),
              },
            ],
          },
        ],
      },
    ],
  };
  assertRawScore(score);
  return JSON.stringify(score);
}

export const WrittenRhythm: StoryObj = {
  args: { mnxJson: fixture("rhythm"), showEditor: true },
};
export const FreeComping: StoryObj = {
  args: { mnxJson: fixture("free"), showEditor: true },
};
