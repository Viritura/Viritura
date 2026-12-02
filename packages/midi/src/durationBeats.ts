import { DURATION_BEATS, type Duration } from "@viritura/core";

export function durationBeats(duration: Duration): number {
  const base = DURATION_BEATS[duration.base] ?? 1;
  if (!duration.dots) return base;
  return base * (2 - Math.pow(2, -duration.dots));
}
