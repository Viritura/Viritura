import { describe, expect, it } from "vitest";
import type { NoteEvent, Score } from "@viritura/core";
import { beamTogetherSelection, breakBeamAfterSelection, getBeamSelectionInfo } from "../commands/beamCommands";
import { addGlissando } from "../commands/glissandoCommands";
import { findForwardSlurTargetId } from "../commands/noteCommands";

// Drum hits keep their noteheads in `kitNotes`; connection commands must treat
// them as notes rather than rests.

function makeKitScore(): Score {
  const hit = (id: string, component: string): NoteEvent => ({
    type: "event",
    id,
    duration: { base: "eighth" },
    kitNotes: [{ kitComponent: component }],
  });
  return {
    mnx: { version: 1 },
    global: { measures: [{ time: { count: 2, unit: 4 } }] },
    parts: [
      {
        id: "p1",
        kit: {
          kick: { sound: "kick", staffPosition: -4 },
          tom: { sound: "tom", staffPosition: 4 },
        },
        measures: [
          {
            sequences: [
              {
                content: [
                  hit("k1", "kick"),
                  { type: "event", id: "r1", duration: { base: "eighth" }, rest: {} },
                  hit("k2", "tom"),
                  hit("k3", "kick"),
                ],
              },
            ],
          },
        ],
      },
    ],
  };
}

function eventById(score: Score, id: string): NoteEvent {
  const event = score.parts[0]!.measures[0]!.sequences[0]!.content.find(
    (item): item is NoteEvent => item.type === "event" && item.id === id,
  );
  if (!event) throw new Error(`Missing event ${id}`);
  return event;
}

describe("connections on drum-kit hits", () => {
  it("finds the next drum hit as a slur target, skipping rests", () => {
    expect(
      findForwardSlurTargetId(makeKitScore(), { partIndex: 0, measureIndex: 0, sequenceIndex: 0, eventIndex: 0 }),
    ).toBe("k2");
  });

  it("beams selected drum hits together and breaks the beam again", () => {
    const score = makeKitScore();
    const selection = { kind: "range", startElementId: "p0/m0/s0/k2", endElementId: "p0/m0/s0/k3" } as const;
    expect(getBeamSelectionInfo(score, selection, 1)).toMatchObject({ isAvailable: true, maxLevel: 1 });

    expect(beamTogetherSelection(score, selection)).toBe(true);
    expect(score.parts[0]!.measures[0]!.beams?.map((beam) => beam.events)).toEqual([["k2", "k3"]]);

    expect(breakBeamAfterSelection(score, { kind: "single", elementId: "p0/m0/s0/k2", elementType: "event" })).toBe(
      true,
    );
    expect(score.parts[0]!.measures[0]!.beams?.some((beam) => beam.events.length > 1) ?? false).toBe(false);
  });

  it.each(["glissando", "portamento"] as const)("draws a %s between drum hits", (kind) => {
    const score = addGlissando(makeKitScore(), { sourceEventId: "k1", targetEventId: "k2", kind });
    expect(eventById(score, "k1").glissandos).toEqual([
      { target: "k2", kind, style: kind === "portamento" ? "straight" : "wavy" },
    ]);
  });

  it("still rejects a glissando onto a rest", () => {
    expect(() => addGlissando(makeKitScore(), { sourceEventId: "k1", targetEventId: "r1" })).toThrow(
      "Target endpoint must be a note or chord.",
    );
  });
});
