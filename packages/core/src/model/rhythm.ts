import { DURATION_BEATS } from "../constants";
import type { Duration, Tuplet } from "./event";

function dottedDurationBeats(duration: Duration): number {
  return DURATION_BEATS[duration.base] * (2 - 2 ** -(duration.dots ?? 0));
}

/**
 * Factor that maps a tuplet's written (inner) time onto the time it occupies
 * (outer), e.g. 2/3 for a triplet of eighths in the time of two. A degenerate
 * ratio with no inner time leaves its contents unscaled.
 */
export function tupletTimeScale(tuplet: Pick<Tuplet, "inner" | "outer">): number {
  const innerBeats = tuplet.inner.multiple * dottedDurationBeats(tuplet.inner.duration);
  const outerBeats = tuplet.outer.multiple * dottedDurationBeats(tuplet.outer.duration);
  return innerBeats > 0 ? outerBeats / innerBeats : 1;
}
