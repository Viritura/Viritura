import { describe, expect, it } from "vitest";
import type { Score } from "@viritura/core";
import { parseElementType } from "../score/elementTypes";
import { hideCondensingLabelByElementId, readGeneratedLabelOverride, setGeneratedLabelOverride } from "./index";

/** One player doubling flute and piccolo; the piccolo enters at bar 2. */
function score(): Score {
  return {
    global: { measures: [{ id: "m1" }, { id: "m2" }] },
    parts: [
      { id: "fl", name: "Flute", measures: [{ sequences: [] }, { sequences: [] }] },
      { id: "picc", name: "Piccolo", measures: [{ sequences: [] }, { sequences: [] }] },
    ],
    performers: [
      {
        parts: ["fl", "picc"],
        instrumentChanges: [
          { location: { measure: "m1", position: { fraction: [0, 1] } }, part: "fl" },
          { location: { measure: "m2", position: { fraction: [0, 1] } }, part: "picc" },
        ],
      },
    ],
  };
}

describe("generated label overrides", () => {
  it("stores condensing label text and visibility per owner measure and slot", () => {
    const target = { partIndex: 0, measureIndex: 0, slot: "entry" } as const;
    const renamed = setGeneratedLabelOverride(score(), target, { text: "unis." })!;
    expect(renamed.parts[0]!.measures[0]!.condensingLabels).toEqual([{ slot: "entry", text: "unis." }]);

    const hidden = hideCondensingLabelByElementId(renamed, "p0/m0/expr-condlabel-entry")!;
    expect(readGeneratedLabelOverride(hidden, target)).toEqual({ text: "unis.", hidden: true });

    const restored = setGeneratedLabelOverride(hidden, target, { text: " ", hidden: false })!;
    expect(restored.parts[0]!.measures[0]!).not.toHaveProperty("condensingLabels");
    expect(parseElementType("p0/m0/expr-condlabel-unison")).toBe("condensing-label");
    expect(parseElementType("p1/m1/expr-condlabel-reminder")).toBe("condensing-label");
  });

  it("edits the incoming part's performer change label and reminder, keeping explicit show", () => {
    const change = { partIndex: 1, measureIndex: 1, slot: "entry" } as const;
    const reminder = { partIndex: 1, measureIndex: 1, slot: "reminder" } as const;
    const original = score();
    const labelled = setGeneratedLabelOverride(original, change, { text: "Muta in Picc.", hidden: false })!;
    const next = setGeneratedLabelOverride(labelled, reminder, { hidden: true })!;
    expect(next.parts[1]!.measures[1]!.condensingLabels).toEqual([
      { slot: "entry", text: "Muta in Picc.", hidden: false },
      { slot: "reminder", hidden: true },
    ]);
    expect(readGeneratedLabelOverride(next, change)).toEqual({ text: "Muta in Picc.", hidden: false });
    const inherited = setGeneratedLabelOverride(next, reminder, {})!;
    expect(inherited.parts[1]!.measures[1]!.condensingLabels).toEqual([
      { slot: "entry", text: "Muta in Picc.", hidden: false },
    ]);
    expect(original.parts[1]!.measures[1]!).not.toHaveProperty("condensingLabels");
    expect(
      hideCondensingLabelByElementId(original, "p1/m1/expr-condlabel-reminder")!.parts[1]!.measures[1]!
        .condensingLabels,
    ).toEqual([{ slot: "reminder", hidden: true }]);
  });
});
