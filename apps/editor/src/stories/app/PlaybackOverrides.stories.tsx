import { useState } from "react";
import type { Meta, StoryObj } from "@storybook/react-vite";
import type { NoteEvent, Score } from "@viritura/core";
import { PlaybackSection } from "../../components/inspector/PlaybackSection";
import { setPlaybackOverride, summarizePlaybackOverrides } from "../../playbackOverrides";

const SCORE: Score = {
  mnx: { version: 1 },
  global: { measures: [{ time: { count: 4, unit: 4 } }] },
  parts: [
    {
      id: "vln",
      name: "Violins I",
      measures: [
        {
          sequences: [
            {
              content: ["C", "D", "E"].map((step, index) => ({
                type: "event",
                id: `event-${index}`,
                duration: { base: "quarter" },
                notes: [{ pitch: { step: step as "C" | "D" | "E", octave: 5 } }],
                ...(index === 0 ? { playback: { technique: "spiccato" } } : {}),
              })),
            },
          ],
        },
      ],
    },
  ],
};

const SELECTION = { kind: "multi", elementIds: ["p0/m0/s0/event-0", "p0/m0/s0/event-1", "p0/m0/s0/event-2"] } as const;

function PlaybackOverridesDemo() {
  const [score, setScore] = useState(SCORE);
  const summary = summarizePlaybackOverrides(score, SELECTION);
  const overrides = (score.parts[0]!.measures[0]!.sequences[0]!.content as NoteEvent[]).map((event) => ({
    id: event.id,
    playback: event.playback ?? null,
  }));
  return (
    <div style={{ display: "flex", gap: 16, alignItems: "flex-start" }}>
      <div style={{ width: 280 }}>
        {summary && (
          <PlaybackSection
            key={JSON.stringify(summary.offsetMs)}
            summary={summary}
            onChange={(patch) => setScore((current) => setPlaybackOverride(current, SELECTION, patch) ?? current)}
          />
        )}
      </div>
      <pre style={{ fontSize: 12 }}>{JSON.stringify(overrides, null, 2)}</pre>
    </div>
  );
}

const meta: Meta<typeof PlaybackOverridesDemo> = {
  title: "Inspector/Playback overrides",
  component: PlaybackOverridesDemo,
};
export default meta;

/** Three selected notes, one already overridden to spiccato, so the articulation shows as mixed. */
export const MixedSelection: StoryObj<typeof PlaybackOverridesDemo> = {};
