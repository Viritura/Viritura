import type { Meta, StoryObj } from "@storybook/react-vite";
import { EditorScorePreview } from "../../storyFixtures/EditorScorePreview";

const mnxJson = JSON.stringify({
  mnx: { version: 1 },
  global: {
    measures: Array.from({ length: 128 }, (_, i) => (i === 0 ? { time: { count: 4, unit: 4 } } : {})),
  },
  parts: [
    {
      id: "flute",
      name: "Flute",
      measures: Array.from({ length: 128 }, () => ({
        sequences: [
          {
            content: ["C", "D", "E", "F"].map((step) => ({
              duration: { base: "quarter" },
              notes: [{ pitch: { step, octave: 5 } }],
            })),
          },
        ],
      })),
    },
  ],
});

const meta: Meta<typeof EditorScorePreview> = {
  title: "MNX Spec/Layout & Scores/Responsive Reader",
  component: EditorScorePreview,
  args: { mnxJson, showEditor: false, viewMode: "page", readerView: { responsive: true, columns: 1 } },
  parameters: { layout: "fullscreen" },
};
export default meta;
type Story = StoryObj<typeof EditorScorePreview>;

export const OneColumn: Story = {};
export const TwoColumns: Story = {
  args: { viewMode: "reader-spread", readerView: { responsive: true, columns: 2 } },
};
export const VerticalGalley: Story = {
  args: { viewMode: "reader-scroll", readerView: { responsive: true, columns: 1, navigation: "scroll" } },
};
export const TwoColumnsWithCover: Story = {
  args: { viewMode: "reader-spread", readerView: { responsive: true, columns: 2, coverPage: "on" } },
};
