import { describe, expect, it } from "vitest";
import type { NoteEvent, Score } from "@viritura/core";
import type { SelectionState } from "../store/selectionStore";
import { setPlaybackOverride, summarizePlaybackOverrides } from "./playbackOverrideCommands";

function event(id: string, rest = false): NoteEvent {
  return {
    type: "event",
    id,
    duration: { base: "quarter" },
    ...(rest ? { rest: {} } : { notes: [{ pitch: { step: "C", octave: 4 } }] }),
  };
}

function score(): Score {
  return {
    mnx: { version: 1 },
    global: { measures: [{ time: { count: 4, unit: 4 } }] },
    parts: [
      {
        id: "vln",
        measures: [{ sequences: [{ content: [event("a"), event("b"), event("r", true), event("c")] }] }],
      } as never,
    ],
  };
}

const select = (...ids: string[]): SelectionState => ({
  kind: "multi",
  elementIds: ids.map((id) => `p0/m0/s0/${id}`),
});

function playback(result: Score, index: number) {
  return (result.parts[0]!.measures[0]!.sequences[0]!.content[index] as NoteEvent).playback;
}

describe("playback overrides", () => {
  it("writes one choice to every selected sounding note and skips rests", () => {
    const next = setPlaybackOverride(score(), select("a", "b", "r"), { technique: "spiccato" })!;

    expect([0, 1, 2, 3].map((index) => playback(next, index)?.technique)).toEqual([
      "spiccato",
      "spiccato",
      undefined,
      undefined,
    ]);
  });

  it("summarizes shared, mixed, and notation values", () => {
    const first = setPlaybackOverride(score(), select("a", "b"), { connection: "rebow", legatoSpeed: "fast" })!;
    const mixed = setPlaybackOverride(first, select("a"), { legatoSpeed: "slow" })!;

    expect(summarizePlaybackOverrides(mixed, select("a", "b", "r"))).toEqual({
      eventCount: 2,
      technique: { kind: "notation" },
      connection: { kind: "value", value: "rebow" },
      legatoSpeed: { kind: "mixed" },
      offsetMs: { kind: "notation" },
    });
    expect(summarizePlaybackOverrides(mixed, select("r"))).toBeNull();
  });

  it("removes the override object when every field returns to the notation default", () => {
    const set = setPlaybackOverride(score(), select("c"), { technique: "pizzicato", offsetMs: 12 })!;
    const reset = setPlaybackOverride(set, select("c"), { technique: undefined, offsetMs: 0 })!;

    expect(playback(set, 3)).toEqual({ technique: "pizzicato", offsetMs: 12 });
    expect(reset.parts[0]!.measures[0]!.sequences[0]!.content[3]).not.toHaveProperty("playback");
  });
});
