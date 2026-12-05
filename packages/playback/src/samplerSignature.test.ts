import { describe, expect, it } from "vitest";
import type { Score } from "@viritura/core";
import { createScorePlaybackTimeline } from "./playbackTimeline";
import { samplerGraphKey, samplerGraphServes } from "./samplerSignature";

type Content = Score["parts"][number]["measures"][number]["sequences"][number]["content"];

function score(): Score {
  return {
    mnx: { version: 1 },
    global: {
      measures: Array.from({ length: 2 }, () => ({
        time: { count: 4, unit: 4 },
        tempos: [{ bpm: 120, value: { base: "quarter" as const } }],
      })),
    },
    parts: [
      {
        id: "flute",
        name: "Flute",
        _x: { viritura: { instrumentId: "wind.flutes.flute", midiProgram: 73 } },
        measures: Array.from({ length: 2 }, (_, m) => ({
          sequences: [
            {
              content: Array.from({ length: 4 }, (_, i) => ({
                type: "event" as const,
                id: `e${m}-${i}`,
                duration: { base: "quarter" as const },
                notes: [{ pitch: { step: "C" as const, octave: 5 } }],
              })),
            },
          ],
        })),
      },
    ],
  };
}

/** Copy-on-write edit of the first sequence, as the editor's Immer updates produce. */
function edit(input: Score, change: (content: Content) => void): Score {
  const part = structuredClone(input.parts[0]!);
  change(part.measures[0]!.sequences[0]!.content);
  return { ...input, parts: [part] };
}

function key(input: Score) {
  return samplerGraphKey(input, createScorePlaybackTimeline(input, undefined, () => {}).timeline);
}

describe("samplerGraphKey", () => {
  it("is served by the installed graph after pitch edits, deletions and insertions", () => {
    const base = score();
    const installed = key(base);
    const pitched = edit(base, (content) => {
      Object.assign(content[0]!, { notes: [{ pitch: { step: "D", octave: 5 } }] });
    });
    const deleted = edit(pitched, (content) => void content.pop());
    const inserted = edit(deleted, (content) =>
      content.push({ type: "event", duration: { base: "quarter" }, notes: [{ pitch: { step: "E", octave: 5 } }] }),
    );
    for (const edited of [pitched, deleted, inserted]) {
      const required = key(edited);
      expect(required.routing).toBe(installed.routing);
      expect(samplerGraphServes(installed, required)).toBe(true);
    }
  });

  it("covers a removed glissando lane but not a new one or an instrument change", () => {
    const base = edit(score(), (content) => {
      Object.assign(content[0]!, { glissandos: [{ target: "e0-1", style: "straight" }] });
      Object.assign(content[1]!, { notes: [{ pitch: { step: "E", octave: 5 } }] });
    });
    const installed = key(base);
    const emptied = key(
      edit(base, (content) => {
        content[1] = { type: "event", id: "e0-1", duration: { base: "quarter" }, rest: {} };
      }),
    );
    expect(emptied.lanes).not.toEqual(installed.lanes);
    expect(samplerGraphServes(installed, emptied)).toBe(true);
    expect(samplerGraphServes(emptied, installed)).toBe(false);

    const added = key(
      edit(base, (content) => {
        Object.assign(content[2]!, { glissandos: [{ target: "e0-3", style: "straight" }] });
      }),
    );
    expect(samplerGraphServes(installed, added)).toBe(false);

    const retimbred = structuredClone(base);
    retimbred.parts[0]!.measures[1]!.instrumentChanges = [{ instrument: "piccolo" }];
    retimbred.parts[0]!._x!.viritura!.instruments = {
      piccolo: { instrumentId: "wind.flutes.flute.piccolo", midiProgram: 72 },
    };
    expect(samplerGraphServes(installed, key(retimbred))).toBe(false);
  });

  it("is not served without an installed graph", () => {
    expect(samplerGraphServes(null, key(score()))).toBe(false);
  });
});
