import {
  measureTempoInstructions,
  type GlobalMeasure,
  type Score,
  type SequenceContent,
  type TimeSignature,
} from "@viritura/core";
import { DEFAULT_BPM } from "./tempoMap";
import { sequenceContentBeats } from "./sequenceContentBeats";

type PlaybackGlobalMeasure = GlobalMeasure & { __playbackNominalTime?: TimeSignature };

function contentBeats(content: readonly SequenceContent[]): number {
  return content.reduce((beats, item) => beats + sequenceContentBeats(item), 0);
}

function writtenMeasureBeats(score: Score, measureIndex: number, minimumBeats: number): number {
  return score.parts.reduce((maxBeats, part) => {
    const measure = part.measures[measureIndex];
    if (!measure) return maxBeats;
    return Math.max(
      maxBeats,
      ...measure.sequences
        .filter((sequence) => !sequence.fullMeasure)
        .map((sequence) => contentBeats(sequence.content)),
    );
  }, minimumBeats);
}

/**
 * Playback-only global measures for pickups and open-meter cadenzas. The
 * displayed time signature remains untouched; timing spans the longest written
 * sequence so every part advances together when the shortened measure ends.
 */
export function playbackGlobalMeasures(score: Score, measureOrder: readonly number[]): GlobalMeasure[] {
  let activeBeats = 4;
  let activeTime: TimeSignature = { count: 4, unit: 4 };
  let activeTempo: NonNullable<GlobalMeasure["tempos"]>[number] = {
    bpm: DEFAULT_BPM,
    value: { base: "quarter" },
  };
  const inheritedTempos: NonNullable<GlobalMeasure["tempos"]>[number][] = [];
  const resolved = score.global.measures.map((original, measureIndex) => {
    inheritedTempos.push(activeTempo);
    if (original.time) activeTime = original.time;
    const measure: GlobalMeasure = {
      ...original,
      time: { ...activeTime },
      tempos: original.tempos,
    };
    const metronomicTempos = measureTempoInstructions(original).filter((tempo) => tempo.bpm !== undefined);
    if (metronomicTempos?.length)
      activeTempo = [...metronomicTempos]
        .sort(
          (a, b) =>
            (a.location?.fraction[0] ?? 0) / (a.location?.fraction[1] ?? 1) -
            (b.location?.fraction[0] ?? 0) / (b.location?.fraction[1] ?? 1),
        )
        .at(-1)!;
    if (measure.time) activeBeats = (measure.time.count * 4) / measure.time.unit;
    if (measureIndex === 0 && measure.number === 0) {
      const pickupBeats = writtenMeasureBeats(score, measureIndex, 0);
      if (pickupBeats > 0) {
        return {
          ...measure,
          __playbackNominalTime: measure.time ? { ...measure.time } : undefined,
          time: {
            ...measure.time,
            count: pickupBeats,
            unit: 4,
          },
        } as PlaybackGlobalMeasure;
      }
    }
    if (measure.time?.display !== "senzaMisura") return measure;

    const cadenzaBeats = writtenMeasureBeats(score, measureIndex, activeBeats);
    return {
      ...measure,
      time: {
        ...measure.time,
        count: cadenzaBeats,
        unit: 4,
      },
    };
  });
  return measureOrder.map((index, expandedIndex) => {
    const measure = resolved[index]!;
    // Continuous bars must not acquire synthetic BPM resets: those truncate
    // active ramps, including at otherwise BPM-free swing anchors.
    if (expandedIndex === 0 || index === measureOrder[expandedIndex - 1]! + 1) return measure;
    if (
      measureTempoInstructions(measure).some(
        (tempo) => tempo.bpm !== undefined && (!tempo.location || tempo.location.fraction[0] === 0),
      )
    )
      return measure;
    return {
      ...measure,
      tempos: [{ ...inheritedTempos[index]!, location: { fraction: [0, 1] } }, ...(measure.tempos ?? [])],
    };
  });
}
