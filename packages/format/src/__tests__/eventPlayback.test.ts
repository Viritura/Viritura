import { describe, expect, it } from "vitest";
import { parseMnx, serializeMnx } from "../mnx";

function mnx(playback: Record<string, unknown>) {
  return {
    mnx: { version: 1 },
    global: { measures: [{}] },
    parts: [
      {
        measures: [
          {
            sequences: [
              {
                content: [
                  {
                    type: "event",
                    id: "e1",
                    duration: { base: "quarter" },
                    notes: [{ pitch: { step: "C", octave: 4 } }],
                    _x: { viritura: { playback } },
                  },
                ],
              },
            ],
          },
        ],
      },
    ],
  };
}

describe("event playback overrides", () => {
  it("round-trips every field", () => {
    const playback = { technique: "spiccato", connection: "rebow", legatoSpeed: "fast", offsetMs: -15 };
    const score = parseMnx(mnx(playback));
    expect(score.parts[0]!.measures[0]!.sequences[0]!.content[0]).toMatchObject({ playback });
    expect(parseMnx(serializeMnx(score))).toEqual(score);
  });

  it("drops an empty override", () => {
    const score = parseMnx(mnx({ offsetMs: 0 }));
    expect(score.parts[0]!.measures[0]!.sequences[0]!.content[0]).not.toHaveProperty("playback");
  });

  it("rejects an unknown technique", () => {
    expect(() => parseMnx(mnx({ technique: "ricochet" }))).toThrow();
  });
});
