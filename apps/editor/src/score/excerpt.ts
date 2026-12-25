import type { Clef, Score } from "@viritura/core";

/** Slice an inclusive measure range, carrying in the prevailing notation context. */
export function sliceSnapshot(source: Score, partIndices: number[], startMeasure: number, endMeasure: number): Score {
  const startM = Math.max(0, startMeasure);
  const endM = Math.min(endMeasure, source.global.measures.length - 1);
  let carryTime = source.global.measures[0]?.time;
  let carryKey = source.global.measures[0]?.key;
  for (let m = 0; m <= startM && m < source.global.measures.length; m++) {
    const gm = source.global.measures[m];
    if (gm?.time) carryTime = gm.time;
    if (gm?.key) carryKey = gm.key;
  }
  const measures = source.global.measures.slice(startM, endM + 1).map((gm, idx) =>
    idx === 0
      ? {
          ...gm,
          ...(carryTime ? { time: gm.time ?? carryTime } : {}),
          ...(carryKey ? { key: gm.key ?? carryKey } : {}),
        }
      : gm,
  );
  const parts = partIndices
    .map((pi) => source.parts[pi])
    .filter((part): part is NonNullable<typeof part> => part !== undefined)
    .map((part) => {
      let carryClef: Clef | undefined;
      for (let m = 0; m <= startM && m < part.measures.length; m++) {
        const clef = part.measures[m]?.clefs?.[0]?.clef;
        if (clef) carryClef = clef;
      }
      const measures = part.measures
        .slice(startM, endM + 1)
        .map((measure, idx) =>
          idx === 0 && !measure.clefs?.length && carryClef ? { ...measure, clefs: [{ clef: carryClef }] } : measure,
        );
      return { ...part, measures };
    });
  return { ...source, global: { ...source.global, measures }, parts, layouts: undefined, scores: undefined };
}
