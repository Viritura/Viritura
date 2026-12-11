import type { Meta, StoryObj } from "@storybook/react-vite";
import { ScorePreview } from "../../storyFixtures/ScorePreview";

const meta: Meta = {
  title: "MNX Spec/Structure/Staff Lines",
  component: ScorePreview,
};
export default meta;
type Story = StoryObj;

const staffLinesMnx = JSON.stringify({
  mnx: { version: 1 },
  global: {
    measures: [{ time: { count: 4, unit: 4 } }, {}, {}],
  },
  parts: [
    {
      id: "percussion",
      name: "Percussion",
      measures: [
        {
          staffConfigs: [{ config: { lines: 1 } }],
          sequences: [
            {
              content: [
                { duration: { base: "quarter" }, rest: {} },
                { duration: { base: "quarter" }, rest: {} },
                { duration: { base: "quarter" }, rest: {} },
                { duration: { base: "quarter" }, rest: {} },
              ],
            },
          ],
        },
        {
          staffConfigs: [{ position: { fraction: [1, 2] }, config: { lines: 5 } }],
          sequences: [
            {
              content: [
                { duration: { base: "quarter" }, rest: {} },
                { duration: { base: "quarter" }, rest: {} },
                { duration: { base: "quarter" }, rest: {} },
                { duration: { base: "quarter" }, rest: {} },
              ],
            },
          ],
        },
        {
          staffConfigs: [{ config: { lines: 0 } }],
          sequences: [{ content: [], fullMeasure: { visualDuration: { base: "whole" } } }],
        },
      ],
    },
  ],
});

/** One-line percussion, a mid-measure transition to five lines, then a zero-line staff. */
export const PositionedChanges: Story = {
  args: { mnxJson: staffLinesMnx },
};

const soundingMeasure = {
  sequences: [{ content: [{ duration: { base: "whole" }, notes: [{ pitch: { step: "B", octave: 4 } }] }] }],
};

/** The silent zero-line staff collapses on system one. Its note still prints on system two. */
export const ZeroLineSystemVisibility: Story = {
  args: {
    mnxJson: JSON.stringify({
      mnx: { version: 1 },
      global: { measures: [{ id: "opening", time: { count: 4, unit: 4 } }, { id: "entry" }] },
      parts: [
        { id: "flute", name: "Flute", measures: [soundingMeasure, soundingMeasure] },
        {
          id: "violin",
          name: "Violin",
          measures: [
            {
              staffConfigs: [{ config: { lines: 0 } }],
              sequences: [{ content: [], fullMeasure: { visualDuration: { base: "whole" } } }],
            },
            soundingMeasure,
          ],
        },
      ],
      layouts: [
        {
          id: "score-layout",
          content: ["flute", "violin"].map((part) => ({ type: "staff", sources: [{ part }] })),
        },
      ],
      scores: [
        {
          name: "Score",
          layout: "score-layout",
          pages: [{ systems: [{ measure: "opening" }, { measure: "entry" }] }],
        },
      ],
    }),
  },
};
