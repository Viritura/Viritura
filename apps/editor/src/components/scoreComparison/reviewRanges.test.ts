import { describe, expect, it } from "vitest";
import { patch, type Score } from "@viritura/core";
import { parseMnx } from "@viritura/format";
import { prepareReview, serializeExcerpt } from "./reviewRanges";

function makeScore(length: number): Score {
  return {
    mnx: { version: 1 },
    global: {
      measures: Array.from({ length }, (_, index) =>
        index === 0 ? { number: 1, time: { count: 3, unit: 4 } } : { number: index + 1 },
      ),
    },
    parts: [],
  };
}

describe("score review excerpts", () => {
  it("shows distant patch targets in separate bounded excerpts with the prevailing meter", () => {
    const current = makeScore(2000);
    const review = prepareReview({
      current,
      patches: [
        patch.setGlobalMeasureField(71, { field: "key", value: { fifths: 2 } }),
        patch.setGlobalMeasureField(1680, { field: "key", value: { fifths: -2 } }),
      ],
    });

    expect(review.changedMeasures).toBe(2);
    expect(review.ranges.map((range) => range.before)).toEqual([
      [70, 72],
      [1679, 1681],
    ]);
    expect(review.ranges[1]?.context).toEqual({ before: [1679, 1681], after: [1679, 1681] });
    const excerpt = parseMnx(JSON.parse(serializeExcerpt(review.after, review.ranges[1]?.after)));
    expect(excerpt.global.measures).toHaveLength(3);
    expect(excerpt.global.measures[0]).toMatchObject({ number: 1680, time: { count: 3, unit: 4 } });
    expect(excerpt.global.measures[1]).toMatchObject({ number: 1681, key: { fifths: -2 } });
    expect(current.global.measures[1680]?.key).toBeUndefined();
  });

  it("pairs the measures after an insertion rather than reporting them all as changed", () => {
    const current = makeScore(2000);
    const measures = [...current.global.measures];
    measures.splice(25, 0, { number: 25, time: { count: 2, unit: 4 } });
    const review = prepareReview({ current, proposed: { ...current, global: { measures } } });

    expect(review.changedMeasures).toBe(1);
    expect(review.ranges).toEqual([
      { before: [24, 25], after: [24, 26], context: { before: [24, 25], after: [24, 26] } },
    ]);
  });

  it("reports score information changes separately from measure changes", () => {
    const current = makeScore(500);
    const review = prepareReview({ current, proposed: { ...current, metadata: { title: "New title" } } });
    expect(review).toMatchObject({ metadataChanged: true, changedMeasures: 0, ranges: [] });
  });

  it("merges nearby changes and keeps one unchanged measure of context on each side", () => {
    const current = makeScore(40);
    const review = prepareReview({
      current,
      patches: [3, 5, 20].map((measure) =>
        patch.setGlobalMeasureField(measure, { field: "key", value: { fifths: 1 } }),
      ),
    });
    expect(review.ranges).toEqual([
      { before: [2, 6], after: [2, 6], context: { before: [2, 4, 6], after: [2, 4, 6] } },
      { before: [19, 21], after: [19, 21], context: { before: [19, 21], after: [19, 21] } },
    ]);
  });

  it("crops a large ensemble's excerpt to the changed parts, without the page header, unless the system itself changes", () => {
    const parts = Array.from({ length: 6 }, (_, index) => ({
      id: `p${index}`,
      measures: Array.from({ length: 10 }, () => ({ sequences: [] })),
    }));
    const current: Score = { ...makeScore(10), parts };
    const proposed = structuredClone(current);
    proposed.parts[2]!.measures[4] = { sequences: [], beams: [] };
    proposed.parts[4]!.measures[5] = { sequences: [], beams: [] };
    const review = prepareReview({ current, proposed });
    expect(review.ranges.map((range) => range.parts)).toEqual([[2, 4]]);
    const titled = { ...review.after, metadata: { title: "Battle Medley", composer: "Uematsu", copyright: "2026" } };
    const excerpt = parseMnx(JSON.parse(serializeExcerpt(titled, review.ranges[0]?.after, [2, 4])));
    expect(excerpt.parts.map((part) => part.id)).toEqual(["p2", "p4"]);
    // The first-page header would otherwise be drawn above the cropped staves.
    expect(excerpt.metadata?.title).toBeUndefined();
    expect(excerpt.metadata?.composer).toBeUndefined();
    expect(excerpt.metadata?.copyright).toBeUndefined();

    proposed.global.measures[5] = { number: 6, key: { fifths: 1 } };
    expect(prepareReview({ current, proposed }).ranges[0]?.parts).toBeUndefined();
    const quartet: Score = { ...current, parts: parts.slice(0, 3) };
    const changedQuartet = structuredClone(quartet);
    changedQuartet.parts[1]!.measures[4] = { sequences: [], beams: [] };
    expect(prepareReview({ current: quartet, proposed: changedQuartet }).ranges[0]?.parts).toBeUndefined();
  });
});
