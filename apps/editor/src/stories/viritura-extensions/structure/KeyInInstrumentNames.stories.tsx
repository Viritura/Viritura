import type { Meta, StoryObj } from "@storybook/react-vite";
import { ScorePreview } from "../../storyFixtures/ScorePreview";

const meta: Meta = {
  title: "Viritura Extensions/Meter & Layout/Key in Instrument Names",
  component: ScorePreview,
};
export default meta;

interface NamedPart {
  id: string;
  name: string;
  shortName: string;
  instrumentId: string;
  halfSteps?: number;
  staffDistance?: number;
  transpositionInName?: "auto" | "show" | "hide";
}

function keyInNameScore(parts: readonly NamedPart[]): string {
  return JSON.stringify({
    mnx: { version: 1 },
    global: { measures: [{ id: "m1", time: { count: 4, unit: 4 } }, { id: "m2" }] },
    layouts: [
      {
        id: "score",
        content: parts.map(({ id }) => ({ type: "staff", sources: [{ part: id }], labelRef: { ref: "auto" } })),
      },
    ],
    scores: [{ name: "Score", layout: "score", useWritten: true }],
    parts: parts.map(({ id, name, shortName, instrumentId, halfSteps, staffDistance, transpositionInName }) => ({
      id,
      name,
      shortName,
      ...(halfSteps ? { transposition: { interval: { halfSteps, staffDistance: staffDistance ?? 0 } } } : {}),
      measures: Array.from({ length: 2 }, (_, index) => ({
        ...(index === 0 ? { clefs: [{ clef: { sign: "G", staffPosition: -2 } }] } : {}),
        sequences: [{ content: [{ duration: { base: "whole" }, notes: [{ pitch: { step: "C", octave: 5 } }] }] }],
      })),
      _x: { viritura: { instrumentId, ...(transpositionInName ? { transpositionInName } : {}) } },
    })),
  });
}

/** Multi-key instruments state every key; other conventions omit only their usual key. */
export const Automatic: StoryObj = {
  render: () => (
    <ScorePreview
      mnxJson={keyInNameScore([
        { id: "tpt", name: "Trumpet", shortName: "Tpt.", instrumentId: "brass.trumpet.c" },
        {
          id: "cl",
          name: "Clarinet",
          shortName: "Cl.",
          instrumentId: "wind.reed.clarinet.bflat",
          halfSteps: 2,
          staffDistance: 1,
        },
        { id: "hn", name: "Horn", shortName: "Hn.", instrumentId: "brass.french-horn", halfSteps: 7, staffDistance: 4 },
        {
          id: "asx",
          name: "Alto Saxophone",
          shortName: "A. Sax.",
          instrumentId: "wind.reed.saxophone.alto",
          halfSteps: 9,
          staffDistance: 5,
        },
        {
          id: "eh",
          name: "English Horn",
          shortName: "E.H.",
          instrumentId: "wind.reed.english-horn",
          halfSteps: 7,
          staffDistance: 4,
        },
      ])}
    />
  ),
};

export const UnusualKeys: StoryObj = {
  render: () => (
    <ScorePreview
      mnxJson={keyInNameScore([
        {
          id: "bcl-bb",
          name: "Bass Clarinet",
          shortName: "B. Cl.",
          instrumentId: "wind.reed.clarinet.bass",
          halfSteps: 14,
          staffDistance: 8,
        },
        {
          id: "bcl-a",
          name: "Bass Clarinet",
          shortName: "B. Cl.",
          instrumentId: "wind.reed.clarinet.bass.a",
          halfSteps: 15,
          staffDistance: 9,
        },
        {
          id: "afl-g",
          name: "Alto Flute",
          shortName: "A. Fl.",
          instrumentId: "wind.flutes.flute.alto",
          halfSteps: 5,
          staffDistance: 3,
        },
        { id: "afl-c", name: "Alto Flute", shortName: "A. Fl.", instrumentId: "wind.flutes.flute.alto" },
        {
          id: "tsx-c",
          name: "Tenor Saxophone",
          shortName: "T. Sax.",
          instrumentId: "wind.reed.saxophone.tenor",
          halfSteps: 12,
          staffDistance: 7,
        },
      ])}
    />
  ),
};

/** Per-instrument Show and Hide override the convention. */
export const Overrides: StoryObj = {
  render: () => (
    <ScorePreview
      mnxJson={keyInNameScore([
        { id: "fl", name: "Flute", shortName: "Fl.", instrumentId: "wind.flutes.flute", transpositionInName: "show" },
        {
          id: "cl",
          name: "Clarinet",
          shortName: "Cl.",
          instrumentId: "wind.reed.clarinet.bflat",
          halfSteps: 2,
          staffDistance: 1,
          transpositionInName: "hide",
        },
        {
          id: "asx",
          name: "Alto Saxophone",
          shortName: "A. Sax.",
          instrumentId: "wind.reed.saxophone.alto",
          halfSteps: 9,
          staffDistance: 5,
          transpositionInName: "show",
        },
      ])}
    />
  ),
};
