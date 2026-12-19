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
    expect(review.ranges.map((range) => range.before?.[0])).toEqual([71, 1680]);
    const excerpt = parseMnx(JSON.parse(serializeExcerpt(review.after, review.ranges[1]?.after)));
    expect(excerpt.global.measures).toHaveLength(6);
    expect(excerpt.global.measures[0]).toMatchObject({
      number: 1681,
      time: { count: 3, unit: 4 },
      key: { fifths: -2 },
    });
    expect(current.global.measures[1680]?.key).toBeUndefined();
  });

  it("pairs the measures after an insertion rather than reporting them all as changed", () => {
    const current = makeScore(2000);
    const measures = [...current.global.measures];
    measures.splice(25, 0, { number: 25, time: { count: 2, unit: 4 } });
    const review = prepareReview({ current, proposed: { ...current, global: { measures } } });

    expect(review.changedMeasures).toBe(1);
    expect(review.ranges).toEqual([{ before: [25, 29], after: [25, 30] }]);
  });

  it("reports score information changes separately from measure changes", () => {
    const current = makeScore(500);
    const review = prepareReview({ current, proposed: { ...current, metadata: { title: "New title" } } });
    expect(review).toMatchObject({ metadataChanged: true, changedMeasures: 0, ranges: [] });
  });
});
