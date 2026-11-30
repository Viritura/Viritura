import type { Meta, StoryObj } from "@storybook/react-vite";
import { EditorScorePreview } from "../../storyFixtures/EditorScorePreview";

const meta: Meta<typeof EditorScorePreview> = {
  title: "App/Write View/Hidden Items",
  component: EditorScorePreview,
};

export default meta;

const mnxJson = JSON.stringify({
  mnx: { version: 1 },
  global: {
    measures: [
      {
        time: { count: 4, unit: 4 },
        _x: {
          viritura: {
            chordSymbols: [
              { position: { fraction: [0, 1] }, root: { step: "C" } },
              { position: { fraction: [1, 4] }, root: { step: "F" }, hide: true },
              { position: { fraction: [1, 2] }, root: { step: "G" } },
            ],
          },
        },
      },
    ],
  },
  parts: [
    {
      id: "piano",
      name: "Piano",
      _x: { viritura: { chordSymbolVisibility: "show" } },
      measures: [
        {
          clefs: [{ clef: { sign: "G", staffPosition: -2 } }],
          sequences: [
            {
              content: [
                { duration: { base: "quarter" }, rest: {} },
                { type: "space", duration: [1, 4] },
                { duration: { base: "half" }, notes: [{ pitch: { step: "G", octave: 4 } }] },
              ],
            },
          ],
        },
      ],
    },
  ],
});

export const WriteMode: StoryObj<typeof EditorScorePreview> = {
  args: { mnxJson, showHiddenItems: true },
};

export const WithChordTrack: StoryObj<typeof EditorScorePreview> = {
  args: { mnxJson, showHiddenItems: true, showChordTrack: true },
};

export const Engraving: StoryObj<typeof EditorScorePreview> = {
  args: { mnxJson, showHiddenItems: false },
};
