import { DURATION_BEATS, type Duration, type SequenceContent } from "@viritura/core";

function durationBeats(duration: Duration): number {
  return DURATION_BEATS[duration.base] * (duration.dots ? 2 - 2 ** -duration.dots : 1);
}

export function sequenceContentBeats(item: SequenceContent): number {
  switch (item.type) {
    case "event":
      return durationBeats(item.duration);
    case "space":
      return (item.duration[0] / item.duration[1]) * 4;
    case "tuplet":
    case "tremolo":
      return durationBeats(item.outer.duration) * item.outer.multiple;
    case "grace":
      return 0;
  }
}
