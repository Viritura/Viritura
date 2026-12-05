import type { PlayheadResolver } from "@viritura/audio";
import type { MidiTimeline } from "@viritura/midi";

export interface ScorePosition {
  measureIndex: number;
  beat: number;
  /** Zero-based repeat pass of the measure; omitted means its first performance. */
  occurrence?: number;
}

export type PlayheadTimeline = Pick<
  MidiTimeline,
  "model" | "measureStartBeats" | "expandedMeasureToOriginal" | "playedSpans"
>;

function performsSourceBeat(timeline: PlayheadTimeline, expandedIndex: number, sourceIndex: number, beat: number) {
  const span = timeline.playedSpans?.[expandedIndex];
  return (
    timeline.expandedMeasureToOriginal[expandedIndex] === sourceIndex &&
    (span === undefined || (beat >= span.startBeat && beat < span.endBeat))
  );
}

/**
 * Resolve a position in the authored score to a performed occurrence (the
 * first unless `occurrence` selects a later repeat pass, clamped to the last).
 * Measures after a repeat have a larger expanded index than their source index.
 */
export function sourceMeasureBeatToSeconds(
  timeline: PlayheadTimeline,
  sourceMeasureIndex: number,
  beat: number,
  occurrence = 0,
): number | null {
  let expandedIndex = -1;
  let passes = 0;
  for (let index = 0; index < timeline.expandedMeasureToOriginal.length && passes <= occurrence; index++) {
    if (!performsSourceBeat(timeline, index, sourceMeasureIndex, beat)) continue;
    expandedIndex = index;
    passes++;
  }
  if (expandedIndex < 0 && timeline.playedSpans) return null;
  const resolvedIndex = expandedIndex >= 0 ? expandedIndex : sourceMeasureIndex;
  const startBeat = timeline.measureStartBeats[resolvedIndex];
  return startBeat === undefined
    ? null
    : timeline.model.timeAtBeat(startBeat + beat - (timeline.playedSpans?.[resolvedIndex]?.startBeat ?? 0));
}

function expandedMeasureAt({ measureStartBeats }: PlayheadTimeline, globalBeat: number): number {
  let expandedMeasureIndex = 0;
  for (let i = 0; i < measureStartBeats.length; i++) {
    if (measureStartBeats[i]! <= globalBeat + 1e-9) expandedMeasureIndex = i;
    else break;
  }
  return expandedMeasureIndex;
}

/** The authored position, including its repeat pass, performed at `scoreTime`. */
export function scorePositionAt(timeline: PlayheadTimeline, scoreTime: number): ScorePosition {
  const globalBeat = timeline.model.beatAtTime(scoreTime);
  const expandedIndex = expandedMeasureAt(timeline, globalBeat);
  const measureIndex = timeline.expandedMeasureToOriginal[expandedIndex] ?? expandedIndex;
  const beat =
    globalBeat -
    (timeline.measureStartBeats[expandedIndex] ?? 0) +
    (timeline.playedSpans?.[expandedIndex]?.startBeat ?? 0);
  let occurrence = 0;
  for (let index = 0; index < expandedIndex; index++) {
    if (performsSourceBeat(timeline, index, measureIndex, beat)) occurrence++;
  }
  return { measureIndex, beat, occurrence };
}

export function createPlayheadResolver(timeline: PlayheadTimeline): PlayheadResolver {
  const { model, measureStartBeats, expandedMeasureToOriginal } = timeline;

  return (scoreTime: number) => {
    const globalBeat = model.beatAtTime(scoreTime);
    const expandedMeasureIndex = expandedMeasureAt(timeline, globalBeat);

    return {
      measureIndex: expandedMeasureToOriginal[expandedMeasureIndex] ?? expandedMeasureIndex,
      beat:
        globalBeat -
        (measureStartBeats[expandedMeasureIndex] ?? 0) +
        (timeline.playedSpans?.[expandedMeasureIndex]?.startBeat ?? 0),
    };
  };
}
