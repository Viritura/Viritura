import { describe, expect, it } from "vitest";
import { parseMnx, serializeMnx } from "../index";

function fixture(mode: string) {
  return {
    mnx: { version: 1 },
    global: { measures: [{}] },
    parts: [
      {
        name: "Guitar",
        measures: [
          {
            sequences: [
              {
                content: [
                  {
                    duration: { base: "quarter" },
                    notes: [
                      {
                        pitch: { step: "C", octave: 2 },
                        notehead: {
                          shape: "slash",
                          _x: { viritura: { slashNotation: mode }, other: { retained: true } },
                        },
                      },
                    ],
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

describe("slash notation", () => {
  it.each(["free", "rhythm"])("round-trips %s mode and other notehead vendors", (mode) => {
    const input = fixture(mode);
    const score = parseMnx(input);
    const serialized = serializeMnx(score);
    expect(serialized.parts[0]?.measures[0]?.sequences[0]?.content[0]).toMatchObject(
      input.parts[0]!.measures[0]!.sequences[0]!.content[0]!,
    );
    expect(parseMnx(serialized)).toEqual(score);
  });
  it("rejects an unknown slash mode at its schema pointer", () => {
    expect(() => parseMnx(fixture("random"))).toThrow(/slashNotation/);
  });
});
