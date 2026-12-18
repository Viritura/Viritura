import { describe, expect, it } from "vitest";
import type { Score } from "@viritura/core";
import { parseElementType } from "../score/elementTypes";
import { hideCondensingLabelByElementId, readGeneratedLabelOverride, setGeneratedLabelOverride } from "./index";

function score(): Score {
  return {
    global: { measures: [{}, {}] },
    parts: [
      {
        id: "P1",
        name: "Flute",
        measures: [
          { sequences: [] },
          { sequences: [], instrumentChanges: [{ instrument: "picc", reminder: { hidden: true } }] },
        ],
      },
    ],
  } as unknown as Score;
}

describe("generated label overrides", () => {
  it("stores condensing label text and visibility per owner measure and slot", () => {
    const target = { kind: "condensing", partIndex: 0, measureIndex: 0, slot: "entry" } as const;
    const renamed = setGeneratedLabelOverride(score(), target, { text: "unis." })!;
    expect(renamed.parts[0]!.measures[0]!.condensingLabels).toEqual([{ slot: "entry", text: "unis." }]);

    const hidden = hideCondensingLabelByElementId(renamed, "p0/m0/expr-condlabel-entry")!;
    expect(readGeneratedLabelOverride(hidden, target)).toEqual({ text: "unis.", hidden: true });

    const restored = setGeneratedLabelOverride(hidden, target, { text: " ", hidden: false })!;
    expect(restored.parts[0]!.measures[0]!).not.toHaveProperty("condensingLabels");
    expect(parseElementType("p0/m0/expr-condlabel-unison")).toBe("condensing-label");
  });

  it("edits the bar-start instrument change instruction and reminder", () => {
    const change = { kind: "instrument-change", partIndex: 0, measureIndex: 1 } as const;
    const reminder = { kind: "instrument-reminder", partIndex: 0, measureIndex: 1 } as const;
    const original = score();
    const next = setGeneratedLabelOverride(original, change, { text: "Muta in Picc." })!;
    expect(next.parts[0]!.measures[1]!.instrumentChanges![0]).toEqual({
      instrument: "picc",
      instruction: { text: "Muta in Picc." },
      reminder: { hidden: true },
    });
    const inherited = setGeneratedLabelOverride(next, reminder, {})!;
    expect(inherited.parts[0]!.measures[1]!.instrumentChanges![0]).not.toHaveProperty("reminder");
    expect(original.parts[0]!.measures[1]!.instrumentChanges![0]).not.toHaveProperty("instruction");
    expect(setGeneratedLabelOverride(original, { ...change, measureIndex: 0 }, { text: "x" })).toBeNull();
  });
});
