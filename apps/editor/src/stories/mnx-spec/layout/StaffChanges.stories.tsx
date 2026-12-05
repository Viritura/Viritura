import type { Meta, StoryObj } from "@storybook/react-vite";
import { ScorePreview } from "../../storyFixtures/ScorePreview";

const meta: Meta = {
  title: "MNX Spec/Layout & Scores/Staff changes",
  component: ScorePreview,
};

export default meta;

const steps = ["C", "D", "E", "F"] as const;
const parts = steps.map((step, index) => ({
  id: `part-${index + 1}`,
  name: `Player ${index + 1}`,
  measures: Array.from({ length: 4 }, () => ({
    sequences: [
      {
        content: Array.from({ length: 4 }, () => ({
          type: "event",
          duration: { base: "quarter" },
          notes: [{ pitch: { step, octave: 4 + (index % 2) } }],
        })),
      },
    ],
  })),
}));

const mnx = JSON.stringify({
  mnx: { version: 1 },
  global: { measures: [{ id: "m1", time: { count: 4, unit: 4 } }, { id: "m2" }, { id: "m3" }, { id: "m4" }] },
  parts,
  layouts: [
    {
      id: "layout",
      content: [
        {
          type: "group",
          symbol: "bracket",
          content: [
            { type: "staff", id: "upper", sources: [{ part: "part-1" }] },
            { type: "staff", id: "lower", sources: [{ part: "part-2" }] },
          ],
        },
      ],
    },
  ],
  scores: [
    {
      name: "Score",
      layout: "layout",
      pages: [
        {
          systems: [
            {
              measure: "m1",
              staffChanges: [
                {
                  staff: "upper",
                  start: { measure: "m2", position: { fraction: [0, 1] } },
                  end: { measure: "m3", position: { fraction: [0, 1] } },
                  sources: [{ part: "part-3" }],
                },
                {
                  staff: "lower",
                  start: { measure: "m2", position: { fraction: [0, 1] } },
                  sources: [{ part: "part-4" }],
                },
              ],
            },
            { measure: "m4" },
          ],
        },
      ],
    },
  ],
});

/** Both staves switch sources at measure 2; the upper reverts at measure 3 and the lower at the next system. */
export const IndependentRanges: StoryObj = {
  name: "Independent source ranges",
  render: () => <ScorePreview mnxJson={mnx} viewMode="page" />,
};
