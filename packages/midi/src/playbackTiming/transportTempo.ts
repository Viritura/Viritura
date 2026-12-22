import type { TimeSignature } from "@viritura/core";
import type { TempoModel } from "../tempoModel";

/**
 * One piece of the transport tempo curve, in the playback timeline's seconds.
 * Within a segment the tempo is linear in quarter-note position, as in
 * {@link TempoModel}, so a plugin host can follow rit./accel. ramps exactly.
 */
export interface TransportTempoSegment {
  /** Timeline seconds where this segment starts. */
  seconds: number;
  /** Quarter-note position at `seconds`. */
  quarters: number;
  /** Quarter-note BPM at `seconds`. */
  bpm: number;
  /** BPM change per quarter note until the next segment; 0 for a constant tempo. */
  slope: number;
  /** A caesura or grand pause: time passes while the position holds at `quarters`. */
  paused: boolean;
}

/** A meter change on the transport, expressed as a plugin-host time signature. */
export interface TransportMeter {
  seconds: number;
  quarters: number;
  numerator: number;
  /** One of 1, 2, 4, 8, or 16, the denominators a plugin host can advertise. */
  denominator: number;
}

/** The tempo and meter curve a plugin host advertises while it plays a score. */
export interface TransportTempoMap {
  segments: TransportTempoSegment[];
  meters: TransportMeter[];
}

const MAX_HOST_DENOMINATOR = 16;

/** Reduce denominators above 16 when the meter allows it; otherwise omit the change. */
function hostMeter(time: TimeSignature): { numerator: number; denominator: number } | undefined {
  let numerator = time.count;
  let denominator = time.unit;
  while (denominator > MAX_HOST_DENOMINATOR && numerator % 2 === 0) {
    numerator /= 2;
    denominator /= 2;
  }
  return denominator <= MAX_HOST_DENOMINATOR ? { numerator, denominator } : undefined;
}

function transportSegments(model: TempoModel): TransportTempoSegment[] {
  const segments: TransportTempoSegment[] = [];
  for (const point of model.breakpoints()) {
    if (point.insertionSeconds > 0) {
      segments.push({
        seconds: point.time - point.insertionSeconds,
        quarters: point.beat,
        bpm: point.beat > 0 ? model.bpmAtBeat(point.beat - 1e-9) : point.bpm,
        slope: 0,
        paused: true,
      });
    }
    segments.push({ seconds: point.time, quarters: point.beat, bpm: point.bpm, slope: point.slope, paused: false });
  }
  return segments;
}

/**
 * Build the transport tempo map for compiled playback timing. Its seconds match
 * the performance-event timeline, including repeats, navigation jumps, ramps,
 * and holds, so hosted plugins see the same tempo the score is played at.
 */
export function transportTempoMap(
  timing: Readonly<{
    model: TempoModel;
    measureStartBeats: readonly number[];
    measureTimeSignatures: readonly TimeSignature[];
  }>,
): TransportTempoMap {
  const meters: TransportMeter[] = [];
  timing.measureStartBeats.forEach((quarters, index) => {
    const time = timing.measureTimeSignatures[index];
    const meter = time && hostMeter(time);
    if (!meter) return;
    const last = meters.at(-1);
    if (last && last.numerator === meter.numerator && last.denominator === meter.denominator) return;
    meters.push({ seconds: timing.model.timeAtBeat(quarters), quarters, ...meter });
  });
  return { segments: transportSegments(timing.model), meters };
}
