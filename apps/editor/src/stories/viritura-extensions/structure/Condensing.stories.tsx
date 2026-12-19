import type { Meta, StoryObj } from "@storybook/react-vite";
import { ScorePreview } from "../../storyFixtures/ScorePreview";

const meta: Meta = {
  title: "Viritura Extensions/Meter & Layout/Condensing",
  component: ScorePreview,
};
export default meta;

const shared = { type: "event", duration: { base: "quarter" }, notes: [{ pitch: { step: "C", octave: 5 } }] };

export const StemmedSolo: StoryObj = {
  parameters: {
    docs: {
      description: {
        story:
          "Flute 2 plays alone with a down-stem instead of a player number, then both flutes share the final note.",
      },
    },
  },
  args: {
    mnxJson: JSON.stringify({
      mnx: { version: 1 },
      global: { measures: [{ time: { count: 3, unit: 4 } }] },
      parts: [
        {
          id: "flute1",
          name: "Flute",
          measures: [
            {
              sequences: [{ content: [{ type: "event", duration: { base: "half" }, rest: {} }, shared] }],
              _x: { viritura: { condensingOverride: "stemmedSolo" } },
            },
          ],
        },
        {
          id: "flute2",
          name: "Flute",
          measures: [
            {
              sequences: [
                {
                  content: [
                    { type: "event", duration: { base: "half" }, notes: [{ pitch: { step: "F", octave: 4 } }] },
                    shared,
                  ],
                },
              ],
            },
          ],
        },
      ],
      layouts: [{ id: "condensed", content: [{ type: "staff", sources: [{ part: "flute1" }, { part: "flute2" }] }] }],
      scores: [{ name: "Condensed", layout: "condensed" }],
    }),
  },
};
