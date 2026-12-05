import type { Meta, StoryObj } from "@storybook/react-vite";
import { ScorePreview } from "../../storyFixtures/ScorePreview";

const meta: Meta = {
  title: "MNX Spec/Instruments & Parts/Percussion",
  component: ScorePreview,
};
export default meta;
type Story = StoryObj;

/** A 5-piece kit playing a basic rock pattern over one bar in 4/4. */
const basicKitMnx = JSON.stringify({
  mnx: { version: 1 },
  global: {
    measures: [{ time: { count: 4, unit: 4 } }],
    sounds: {
      "snd-kick": { midiNumber: 36, name: "Bass Drum 1" },
      "snd-snare": { midiNumber: 38, name: "Acoustic Snare" },
      "snd-hh": { midiNumber: 42, name: "Closed Hi-Hat" },
      "snd-crash": { midiNumber: 49, name: "Crash Cymbal 1" },
    },
  },
  parts: [
    {
      id: "p1",
      name: "Drum Kit",
      kit: {
        crash: { name: "Crash", sound: "snd-crash", staffPosition: 6, notehead: { shape: "x" } },
        hh: { name: "Hi-Hat", sound: "snd-hh", staffPosition: 5, notehead: { shape: "x" } },
        snare: { name: "Snare", sound: "snd-snare", staffPosition: 1 },
        kick: { name: "Kick", sound: "snd-kick", staffPosition: -3 },
      },
      measures: [
        {
          clefs: [{ clef: { sign: "P", staffPosition: 0 } }],
          sequences: [
            {
              content: [
                { duration: { base: "quarter" }, kitNotes: [{ kitComponent: "kick" }] },
                { duration: { base: "quarter" }, kitNotes: [{ kitComponent: "snare" }] },
                { duration: { base: "quarter" }, kitNotes: [{ kitComponent: "kick" }] },
                { duration: { base: "quarter" }, kitNotes: [{ kitComponent: "snare" }] },
              ],
            },
          ],
        },
      ],
    },
  ],
});

export const BasicKit: Story = { args: { mnxJson: basicKitMnx } };

/**
 * Beamed drum hits with a slur, a glissando between toms and a
 * laissez-vibrer tie on the crash.
 */
const kitConnectionsMnx = JSON.stringify({
  mnx: { version: 1 },
  global: {
    measures: [{ time: { count: 4, unit: 4 } }],
    sounds: {
      "snd-kick": { midiNumber: 36, name: "Bass Drum 1" },
      "snd-snare": { midiNumber: 38, name: "Acoustic Snare" },
      "snd-tom-low": { midiNumber: 45, name: "Low Tom" },
      "snd-tom-high": { midiNumber: 50, name: "High Tom" },
      "snd-crash": { midiNumber: 49, name: "Crash Cymbal 1" },
    },
  },
  parts: [
    {
      id: "p1",
      name: "Drum Kit",
      kit: {
        crash: { name: "Crash", sound: "snd-crash", staffPosition: 6, notehead: { shape: "x" } },
        tomHigh: { name: "High Tom", sound: "snd-tom-high", staffPosition: 3 },
        snare: { name: "Snare", sound: "snd-snare", staffPosition: 1 },
        tomLow: { name: "Low Tom", sound: "snd-tom-low", staffPosition: -1 },
        kick: { name: "Kick", sound: "snd-kick", staffPosition: -3 },
      },
      measures: [
        {
          clefs: [{ clef: { sign: "P", staffPosition: 0 } }],
          sequences: [
            {
              content: [
                {
                  id: "e1",
                  duration: { base: "eighth" },
                  kitNotes: [{ kitComponent: "snare" }],
                  slurs: [{ target: "e4" }],
                },
                { id: "e2", duration: { base: "eighth" }, kitNotes: [{ kitComponent: "snare" }] },
                {
                  id: "e3",
                  duration: { base: "eighth" },
                  kitNotes: [{ kitComponent: "tomLow" }],
                  _x: { viritura: { glissandos: [{ target: "e4", style: "wavy" }] } },
                },
                { id: "e4", duration: { base: "eighth" }, kitNotes: [{ kitComponent: "tomHigh" }] },
                { id: "e5", duration: { base: "quarter" }, kitNotes: [{ kitComponent: "snare" }] },
                {
                  id: "e6",
                  duration: { base: "quarter" },
                  kitNotes: [{ kitComponent: "crash", ties: [{ lv: true }] }, { kitComponent: "kick" }],
                },
              ],
            },
          ],
        },
      ],
    },
  ],
});

export const Connections: Story = { args: { mnxJson: kitConnectionsMnx } };
