import type { ResolvedMeter } from "@viritura/core";

/**
 * Primary metric regions used by automatic notation (standard engraving
 * practice). Authored and irregular groupings keep every group separate;
 * meters with equal beats may merge across beats up to the half-bar when they
 * have an even number of beats, or across the whole bar otherwise.
 */
export function primaryMetricBoundaries(meter: ResolvedMeter): readonly number[] {
  const groups = meter.beatStructure;
  const irregular = groups.some((group) => group !== groups[0]);
  if (meter.source === "authored" || irregular) return meter.beatBoundaries;
  const measureDuration = (meter.count * 4) / meter.unit;
  return groups.length % 2 === 0 ? [0, measureDuration / 2, measureDuration] : [0, measureDuration];
}
