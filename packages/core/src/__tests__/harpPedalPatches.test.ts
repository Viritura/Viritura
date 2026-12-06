import { describe, expect, it } from "vitest";
import type { HarpPedalSetting } from "../model/harp";
import type { Score } from "../model/score";
import { applyPatchesToScore, patch, PatchTargetMissing } from "../patches";

const NATURAL = { D: 0, C: 0, B: 0, E: 0, F: 0, G: 0, A: 0 } as const;

function makeScore(instrumentId = "pluck.harp"): Score {
  const measure = (): Score["parts"][number]["measures"][number] => ({
    sequences: [{ staff: 1, content: [{ type: "event", id: "e", duration: { base: "whole" }, rest: {} }] }],
  });
  return {
    mnx: { version: 1 },
    global: { measures: [{ id: "m1", time: { count: 4, unit: 4 } }, { id: "m2" }] },
    parts: [
      { id: "harp", name: "Harp", staves: 2, _x: { viritura: { instrumentId } }, measures: [measure(), measure()] },
    ],
  };
}

function setting(id: string, fraction: [number, number], overrides: Partial<HarpPedalSetting> = {}): HarpPedalSetting {
  return { id, position: { fraction }, tuning: { ...NATURAL }, ...overrides };
}

const first = { partId: "harp", measureIndex: 0 };

describe("harp pedal setting patches", () => {
  it("inserts settings in position order and replaces by position or id", () => {
    const calculated = setting("late", [1, 2], { source: "calculated", tuning: { ...NATURAL, C: 1 } });
    const inserted = applyPatchesToScore(makeScore(), [
      patch.setHarpPedalSetting(first, calculated),
      patch.setHarpPedalSetting(first, setting("early", [0, 1], { staff: 2 })),
    ]);
    expect(inserted.parts[0]!.measures[0]!.harpPedals?.map((item) => item.id)).toEqual(["early", "late"]);
    expect(inserted.parts[0]!.measures[0]!.harpPedals?.[1]).toEqual(calculated);
    expect(inserted.parts[0]!.measures[0]!.harpPedals?.[1]).not.toBe(calculated);

    const replaced = applyPatchesToScore(inserted, [
      patch.setHarpPedalSetting(first, setting("other", [2, 4], { tuning: { ...NATURAL, B: -1 } })),
      patch.setHarpPedalSetting(first, setting("early", [1, 4])),
    ]);
    expect(
      replaced.parts[0]!.measures[0]!.harpPedals?.map((item) => [item.id, item.position.fraction, item.tuning.B]),
    ).toEqual([
      ["early", [1, 4], 0],
      ["other", [2, 4], -1],
    ]);
  });

  it("removes a setting by equivalent position and drops the empty list", () => {
    const withSetting = applyPatchesToScore(makeScore(), [patch.setHarpPedalSetting(first, setting("s", [1, 2]))]);
    const removed = applyPatchesToScore(withSetting, [patch.removeHarpPedalSetting(first, { fraction: [2, 4] })]);
    expect(removed.parts[0]!.measures[0]!.harpPedals).toBeUndefined();
    expect(() => applyPatchesToScore(removed, [patch.removeHarpPedalSetting(first, { fraction: [0, 1] })])).toThrow(
      PatchTargetMissing,
    );
  });

  it.each([
    ["a non-harp part", makeScore("keys.piano"), setting("s", [0, 1])],
    ["a fraction outside the measure", makeScore(), setting("s", [1, 1])],
    ["a zero denominator", makeScore(), setting("s", [0, 0])],
    ["a missing staff", makeScore(), setting("s", [0, 1], { staff: 3 })],
    ["an invalid pedal position", makeScore(), setting("s", [0, 1], { tuning: { ...NATURAL, A: 2 as 1 } })],
    ["an empty id", makeScore(), setting("", [0, 1])],
  ])("rejects %s", (_label, source, value) => {
    expect(() => applyPatchesToScore(source, [patch.setHarpPedalSetting(first, value)])).toThrow(PatchTargetMissing);
  });

  it("rejects an id already used by a setting in another measure", () => {
    const source = applyPatchesToScore(makeScore(), [
      patch.setHarpPedalSetting({ partId: "harp", measureIndex: 1 }, setting("shared", [0, 1])),
    ]);
    expect(() => applyPatchesToScore(source, [patch.setHarpPedalSetting(first, setting("shared", [0, 1]))])).toThrow(
      PatchTargetMissing,
    );
  });
});
