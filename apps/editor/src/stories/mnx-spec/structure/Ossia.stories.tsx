import type { Meta, StoryObj } from "@storybook/react-vite";
import { ScorePreview } from "../../storyFixtures/ScorePreview";

const meta: Meta = {
  title: "MNX Spec/Structure/Ossia",
  component: ScorePreview,
};
export default meta;
type Story = StoryObj;

type Pitch = [step: string, octave: number, alter?: number];

function quarters(pitches: Pitch[]) {
  return {
    sequences: [
      {
        content: pitches.map(([step, octave, alter]) => ({
          duration: { base: "quarter" },
          notes: [{ pitch: alter === undefined ? { step, octave } : { step, octave, alter } }],
        })),
      },
    ],
  };
}

const mainLine: Pitch[][] = [
  [
    ["D", 5],
    ["C", 5, 1],
    ["B", 4],
    ["A", 4],
  ],
  [
    ["G", 4],
    ["F", 4, 1],
    ["E", 4],
    ["D", 4],
  ],
  [
    ["E", 4],
    ["F", 4, 1],
    ["G", 4],
    ["A", 4],
  ],
  [
    ["B", 4],
    ["C", 5, 1],
    ["D", 5],
    ["D", 5],
  ],
];

const easierLine: Pitch[][] = [
  [
    ["D", 5],
    ["D", 5],
    ["B", 4],
    ["B", 4],
  ],
  [
    ["G", 4],
    ["G", 4],
    ["D", 4],
    ["D", 4],
  ],
  [
    ["E", 4],
    ["E", 4],
    ["A", 4],
    ["A", 4],
  ],
  [
    ["B", 4],
    ["B", 4],
    ["D", 5],
    ["D", 5],
  ],
];

const cutaway = {
  sequences: [{ content: [{ duration: { base: "whole" }, rest: {} }] }],
};

/**
 * The ossia staff is an ordinary MNX staff. A `staffConfigs` change to zero
 * lines punches it out, and a change back to five lines brings it in, with its
 * clef and key restated at the entry.
 */
function ossiaScore(shown: Set<number>): string {
  const ossiaMeasure = (index: number) => {
    const pitches = easierLine[index];
    return {
      staffConfigs:
        index === 0 || shown.has(index) !== shown.has(index - 1)
          ? [{ config: { lines: shown.has(index) ? 5 : 0 } }]
          : undefined,
      sequences: shown.has(index) && pitches ? quarters(pitches).sequences : cutaway.sequences,
    };
  };
  return JSON.stringify({
    mnx: { version: 1 },
    global: {
      measures: [{ id: "m1", time: { count: 4, unit: 4 }, key: { fifths: 2 } }, {}, {}, {}],
    },
    parts: [
      {
        id: "violin",
        name: "Violin",
        staves: 2,
        measures: mainLine.map((pitches, index) => {
          const ossia = ossiaMeasure(index);
          return {
            sequences: [
              ...quarters(pitches).sequences,
              ...ossia.sequences.map((sequence) => ({ ...sequence, staff: 2 })),
            ],
            staffConfigs: ossia.staffConfigs?.map((change) => ({ ...change, staff: 2 })),
            ...(index === 0
              ? {
                  clefs: [1, 2].map((staff) => ({
                    staff,
                    clef: { sign: "G", staffPosition: -2 },
                  })),
                }
              : {}),
          };
        }),
      },
    ],
    layouts: [
      {
        id: "ossia-layout",
        content: [
          {
            type: "group",
            symbol: "noSymbol",
            content: [
              { type: "staff", sources: [{ part: "violin", staff: 2 }] },
              { type: "staff", sources: [{ part: "violin", staff: 1 }] },
            ],
          },
        ],
      },
    ],
    scores: [{ name: "Score", layout: "ossia-layout", pages: [{ systems: [{ measure: "m1" }] }] }],
  });
}

/** The ossia enters at bar 2 and leaves after bar 3, both within the same system. */
export const EntersAndExitsMidSystem: Story = {
  args: { mnxJson: ossiaScore(new Set([1, 2])) },
};

/** The ossia enters at bar 3 and runs to the end of the system. */
export const EntersMidSystem: Story = {
  args: { mnxJson: ossiaScore(new Set([2, 3])) },
};

/** The ossia starts with the system and leaves after bar 2. */
export const ExitsMidSystem: Story = {
  args: { mnxJson: ossiaScore(new Set([0, 1])) },
};
