import type { Part } from "../part";
import type { HarpPedalSetting } from "./index";

type Fraction = readonly [number, number];

function comparePositions(a: Fraction, b: Fraction): number {
  const difference = BigInt(a[0]) * BigInt(b[1]) - BigInt(b[0]) * BigInt(a[1]);
  return difference < 0n ? -1 : difference > 0n ? 1 : 0;
}

/**
 * Whether the part is a concert pedal harp. A doubling harpist plays a
 * separate harp part, so harp identity never changes within a part.
 */
export function partHasHarpSegment(part: Part): boolean {
  return part._x?.viritura?.instrumentId === "pluck.harp";
}

/** Whether `position` of `measureIndex` lies in a concert pedal harp part. */
export function isHarpInstrumentAt(part: Part, measureIndex: number, position: Fraction = [0, 1]): boolean {
  return (
    Number.isInteger(measureIndex) &&
    part.measures[measureIndex] !== undefined &&
    position[1] > 0 &&
    partHasHarpSegment(part)
  );
}

/** The latest full snapshot at or before the position, or undefined when its state is unknown. */
export function resolveHarpPedalState(
  part: Part,
  measureIndex: number,
  position: Fraction = [0, 1],
): HarpPedalSetting | undefined {
  if (!isHarpInstrumentAt(part, measureIndex, position)) return undefined;
  let latest: HarpPedalSetting | undefined;
  let latestMeasure = -1;
  for (let index = 0; index <= measureIndex; index++) {
    for (const setting of part.measures[index]?.harpPedals ?? []) {
      const fraction = setting.position.fraction;
      if (index === measureIndex && comparePositions(fraction, position) > 0) continue;
      if (
        index > latestMeasure ||
        (index === latestMeasure && latest && comparePositions(fraction, latest.position.fraction) > 0)
      ) {
        latest = setting;
        latestMeasure = index;
      }
    }
  }
  return latest;
}
