import type { ImpulseResponse } from "../offlineDsp";
import type { RectangularRoom } from "./imageSourcePaths";

export interface LateFieldImpulse extends ImpulseResponse {
  /** Reverberation time estimated from the recording, extrapolated to 60 dB of decay. */
  reverbTimeSeconds: number;
}

/** Energy within this window after the strongest arrival is treated as the recorded direct sound. */
const DIRECT_WINDOW_SECONDS = 0.0025;
const MIN_EARLY_WINDOW_SECONDS = 0.02;
const MAX_EARLY_WINDOW_SECONDS = 0.08;
const DEFAULT_FADE_SECONDS = 0.01;

function validateImpulse(impulse: ImpulseResponse, sampleRate: number): number {
  if (!Number.isFinite(sampleRate) || sampleRate <= 0) {
    throw new RangeError("Impulse response sample rate must be finite and greater than zero.");
  }
  const length = impulse.channels[0]?.length ?? 0;
  if (length === 0 || impulse.channels.some((channel) => channel.length !== length)) {
    throw new RangeError("Impulse response channels must be nonempty and equal in length.");
  }
  return length;
}

function energyEnvelope(impulse: ImpulseResponse, length: number): Float64Array {
  const envelope = new Float64Array(length);
  for (const channel of impulse.channels) {
    for (let index = 0; index < length; index++) envelope[index]! += channel[index]! * channel[index]!;
  }
  return envelope;
}

function strongestArrival(envelope: Float64Array): number {
  let peak = 0;
  for (let index = 1; index < envelope.length; index++) if (envelope[index]! > envelope[peak]!) peak = index;
  return peak;
}

/**
 * Estimate reverberation time with Schroeder backward integration: the
 * -5 to -25 dB decay (T20) extrapolated to 60 dB, falling back to T10 when
 * a short recording reaches its noise floor first.
 */
export function estimateReverbTimeSeconds(impulse: ImpulseResponse, sampleRate: number): number {
  const envelope = energyEnvelope(impulse, validateImpulse(impulse, sampleRate));
  return estimateDecay(envelope, strongestArrival(envelope), sampleRate);
}

function estimateDecay(envelope: Float64Array, start: number, sampleRate: number): number {
  const length = envelope.length;
  const remaining = new Float64Array(length - start);
  let sum = 0;
  for (let index = length - 1; index >= start; index--) {
    sum += envelope[index]!;
    remaining[index - start] = sum;
  }
  if (sum === 0) throw new RangeError("Impulse response is silent.");
  const crossing = (decibels: number) => remaining.findIndex((value) => value <= sum * 10 ** (decibels / 10));
  const begin = crossing(-5);
  for (const [end, scale] of [
    [-25, 3],
    [-15, 6],
  ] as const) {
    const finish = crossing(end);
    if (begin >= 0 && finish > begin) return (scale * (finish - begin)) / sampleRate;
  }
  throw new RangeError("Impulse response does not decay enough to estimate reverberation time.");
}

/** Room volume; a ceiling is required because a plan has no volume. */
function roomVolumeCubicMeters(room: RectangularRoom): number {
  if (!room.ceiling) throw new RangeError("Room volume requires a ceiling height.");
  const { xMin, xMax, yMin, yMax } = room.bounds;
  return (xMax - xMin) * (yMax - yMin) * room.ceiling.heightMeters;
}

/**
 * Standard room-acoustics critical distance, where direct and diffuse
 * reverberant energy are equal for an omnidirectional source.
 */
function criticalDistanceMeters(volumeCubicMeters: number, reverbTimeSeconds: number): number {
  if (
    !Number.isFinite(volumeCubicMeters) ||
    volumeCubicMeters <= 0 ||
    !Number.isFinite(reverbTimeSeconds) ||
    reverbTimeSeconds <= 0
  ) {
    throw new RangeError("Room volume and reverberation time must be finite and greater than zero.");
  }
  return 0.057 * Math.sqrt(volumeCubicMeters / reverbTimeSeconds);
}

/**
 * Duration of the early-reflection window after the direct sound. Uses the
 * standard mixing-time estimate of sqrt(V) milliseconds, bounded by the
 * 80 ms clarity boundary so large halls never leave a gap before the tail.
 */
export function earlyReflectionWindowSeconds(room: RectangularRoom): number {
  const mixingTime = Math.sqrt(roomVolumeCubicMeters(room)) / 1000;
  return Math.min(MAX_EARLY_WINDOW_SECONDS, Math.max(MIN_EARLY_WINDOW_SECONDS, mixingTime));
}

/**
 * Convert a recorded impulse response into a late-field-only response. The
 * strongest arrival is moved to time zero so the tail keeps its recorded
 * timing after the rendered direct sound. The early section is replaced by
 * silence and the tail fades in up to `splitSeconds`. Scaling uses the
 * recording's reverberant energy before the fade, summed across channels.
 */
export function prepareLateFieldImpulse(
  impulse: ImpulseResponse,
  sampleRate: number,
  splitSeconds: number,
  fadeSeconds = DEFAULT_FADE_SECONDS,
): LateFieldImpulse {
  const length = validateImpulse(impulse, sampleRate);
  if (!Number.isFinite(splitSeconds) || splitSeconds < 0 || !Number.isFinite(fadeSeconds) || fadeSeconds < 0) {
    throw new RangeError("Late-field split and fade must be finite and nonnegative.");
  }
  const envelope = energyEnvelope(impulse, length);
  const start = strongestArrival(envelope);
  const reverbTimeSeconds = estimateDecay(envelope, start, sampleRate);
  const directEnd = Math.min(length, start + Math.ceil(DIRECT_WINDOW_SECONDS * sampleRate));
  let reverberantEnergy = 0;
  for (let index = directEnd; index < length; index++) reverberantEnergy += envelope[index]!;
  if (reverberantEnergy === 0) throw new RangeError("Impulse response has no reverberant energy.");

  const scale = 1 / Math.sqrt(reverberantEnergy);
  const splitSample = splitSeconds * sampleRate;
  const fadeSamples = Math.min(fadeSeconds, splitSeconds) * sampleRate;
  const fadeStart = splitSample - fadeSamples;
  if (splitSample >= length - start) throw new RangeError("Late-field split falls outside the impulse response.");
  const channels = impulse.channels.map((channel) => {
    const output = new Float32Array(length - start);
    for (let index = Math.max(0, Math.ceil(fadeStart)); index < output.length; index++) {
      const weight = index >= splitSample ? 1 : 0.5 - 0.5 * Math.cos((Math.PI * (index - fadeStart)) / fadeSamples);
      output[index] = channel[start + index]! * scale * weight;
    }
    return output;
  });
  return { channels, reverbTimeSeconds };
}

/**
 * Send gain for the late field. It depends on the room but not on source
 * position, so a distant player's total level falls far less than its direct
 * sound, as in a real hall.
 */
export function lateFieldGain(room: RectangularRoom, reverbTimeSeconds: number): number {
  return 1 / criticalDistanceMeters(roomVolumeCubicMeters(room), reverbTimeSeconds);
}
