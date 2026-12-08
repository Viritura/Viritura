import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { applyPatchesToScore, patch, type NoteEvent, type Score } from "@viritura/core";
import { parseMnx, serializeMnx } from "@viritura/format";
import { describe, expect, it } from "vitest";
import { diffRemoteScoreContent } from "./remoteScorePatches";

const scorePath = resolve(process.cwd(), "../../mnx/fixtures/notation/articulations.mnx");

function firstEvent(score: Score): { event: NoteEvent; partId: string; measureIndex: number; voice: number } {
  for (const [partIndex, part] of score.parts.entries()) {
    for (const [measureIndex, measure] of part.measures.entries()) {
      for (const [voice, sequence] of measure.sequences.entries()) {
        const event = sequence.content.find((item) => item.type === "event");
        if (event?.type === "event" && event.notes?.length) {
          const partId = score.parts[partIndex]!.id;
          if (partId) return { event, partId, measureIndex, voice };
        }
      }
    }
  }
  throw new Error("Fixture contains no note event");
}

describe("diffRemoteScoreContent", () => {
  it("translates parsed remote edits into sequence patches", () => {
    const source = JSON.parse(readFileSync(scorePath, "utf8")) as unknown;
    const before = parseMnx(source);
    const { event, partId, measureIndex, voice } = firstEvent(before);
    const next = applyPatchesToScore(before, [
      patch.setNotePitch(
        {
          sequencePath: { partId, measureIndex, voice },
          eventId: event.id!,
        },
        event.notes![0]!.id!,
        { step: "G", octave: 4 },
      ),
    ]);
    const parsedRemote = parseMnx(JSON.parse(JSON.stringify(serializeMnx(next))) as unknown);

    const patches = diffRemoteScoreContent(before, parsedRemote);
    expect(patches).toHaveLength(1);
    expect(patches?.[0]).toMatchObject({
      kind: "setSequenceContent",
      sequencePath: { partId, measureIndex, voice },
    });
    const applied = applyPatchesToScore(before, patches!);
    expect(applied).toEqual(parsedRemote);
    for (let index = 0; index < before.parts[0]!.measures.length; index++) {
      if (index !== measureIndex) {
        expect(applied.parts[0]!.measures[index]).toBe(before.parts[0]!.measures[index]);
      }
    }
  });

  it("uses the full-load fallback for changes outside existing voice content", () => {
    const before = parseMnx(JSON.parse(readFileSync(scorePath, "utf8")) as unknown);
    const next = structuredClone(before);
    next.parts[0]!.name += " updated";

    expect(diffRemoteScoreContent(before, next)).toBeUndefined();
  });
});
