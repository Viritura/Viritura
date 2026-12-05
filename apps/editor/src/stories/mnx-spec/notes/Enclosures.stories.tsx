import type { Meta, StoryObj } from "@storybook/react-vite";
import noteEnclosures from "../../../../../../packages/format/fixtures/mnx/note-enclosures.mnx?raw";
import { ScorePreview } from "../../storyFixtures/ScorePreview";

const meta: Meta = {
  title: "MNX Spec/Notes & Rests/Enclosures",
  component: ScorePreview,
};

export default meta;

export const OfficialNoteEnclosures: StoryObj = {
  name: "Notes, nested accidentals, chords, and percussion",
  render: () => <ScorePreview mnxJson={noteEnclosures} />,
};

const rests = {
  mnx: { version: 1 },
  global: { measures: [{ time: { count: 4, unit: 4 } }, {}, {}] },
  parts: [
    {
      measures: [
        {
          sequences: [
            {
              content: [
                {
                  duration: { base: "quarter", dots: 1 },
                  rest: { markings: { enclosure: { symbol: "parentheses" } } },
                },
                { duration: { base: "eighth", dots: 2 }, rest: { markings: { enclosure: { symbol: "brackets" } } } },
                { duration: { base: "quarter" }, notes: [{ pitch: { step: "C", octave: 5 } }] },
              ],
            },
          ],
        },
        {
          sequences: [
            {
              content: [],
              fullMeasure: {
                visualDuration: { base: "whole" },
                markings: { enclosure: { symbol: "parentheses" } },
              },
            },
          ],
        },
        {
          sequences: [
            {
              content: [],
              fullMeasure: {
                visualDuration: { base: "whole" },
                markings: { enclosure: { symbol: "brackets" } },
              },
            },
          ],
        },
      ],
    },
  ],
};

export const RestEnclosures: StoryObj = {
  name: "Dotted and full-measure rests",
  render: () => <ScorePreview mnxJson={JSON.stringify(rests)} />,
};
