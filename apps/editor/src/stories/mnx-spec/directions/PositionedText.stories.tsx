import type { Meta, StoryObj } from "@storybook/react-vite";
import { ScorePreview } from "../../storyFixtures/ScorePreview";

const meta: Meta = {
  title: "MNX Spec/Dynamics & Tempo/Positioned Text",
  component: ScorePreview,
};

export default meta;

const directions = [
  { text: "part above", placement: "above" },
  { text: "part below", placement: "below" },
  { text: "part auto", placement: "auto" },
  { text: "part between", placement: "between" },
  { text: "staff 2", placement: "above", staff: 2 },
];

const score = {
  mnx: { version: 1 },
  global: {
    measures: directions.map((_, index) =>
      index === 0
        ? {
            time: { count: 4, unit: 4 },
            _x: {
              viritura: {
                systemText: [
                  {
                    id: "system-text",
                    text: [{ text: "Global system text" }],
                    position: { fraction: [0, 1] },
                    placement: "above",
                  },
                ],
              },
            },
          }
        : {},
    ),
  },
  parts: [
    {
      id: "piano",
      name: "Piano",
      staves: 2,
      measures: directions.map(({ text, ...direction }) => ({
        text: [{ type: "expression", text: [{ text }], position: { fraction: [0, 1] }, ...direction }],
        sequences: [
          { staff: 1, content: [{ duration: { base: "whole" }, notes: [{ pitch: { step: "C", octave: 5 } }] }] },
          { staff: 2, content: [{ duration: { base: "whole" }, notes: [{ pitch: { step: "C", octave: 3 } }] }] },
        ],
      })),
    },
    {
      id: "flute",
      name: "Flute",
      measures: directions.map(() => ({
        sequences: [{ content: [{ duration: { base: "whole" }, notes: [{ pitch: { step: "G", octave: 5 } }] }] }],
      })),
    },
  ],
};

export const PartAndSystemScope: StoryObj = {
  name: "Part-wide, staff-specific, and system text",
  render: () => <ScorePreview mnxJson={JSON.stringify(score)} />,
};
