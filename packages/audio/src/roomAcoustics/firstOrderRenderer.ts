import type { SpatialPosition } from "../SpatialNode";
import { firstOrderReflectionPaths, type RectangularRoom } from "./imageSourcePaths";

const LOW_BAND_CUTOFF_HZ = 250;
const HIGH_BAND_CUTOFF_HZ = 4_000;
const MIN_DISTANCE_METERS = 1;
const FILTER_TAIL_SECONDS = 0.1;

export interface FirstOrderRoomRender {
  left: Float32Array;
  right: Float32Array;
}

function onePoleLowpass(input: Float32Array, sampleRate: number, cutoffHz: number): Float32Array {
  const alpha = 1 - Math.exp((-2 * Math.PI * cutoffHz) / sampleRate);
  const output = new Float32Array(input.length);
  let state = 0;
  for (let index = 0; index < input.length; index++) {
    state += alpha * (input[index]! - state);
    output[index] = state;
  }
  return output;
}

function panGains(azimuthRadians: number): { left: number; right: number } {
  const pan = Math.max(-1, Math.min(1, Math.sin(azimuthRadians)));
  const angle = ((pan + 1) * Math.PI) / 4;
  return { left: Math.cos(angle), right: Math.sin(angle) };
}

function addPanned(
  left: Float32Array,
  right: Float32Array,
  sampleIndex: number,
  sample: number,
  azimuthRadians: number,
  gain: number,
): void {
  const pan = panGains(azimuthRadians);
  left[sampleIndex] = left[sampleIndex]! + sample * gain * pan.left;
  right[sampleIndex] = right[sampleIndex]! + sample * gain * pan.right;
}

function delayedSample(input: Float32Array, outputIndex: number, delaySamples: number): number {
  const inputPosition = outputIndex - delaySamples;
  const lowerIndex = Math.floor(inputPosition);
  if (lowerIndex < 0 || lowerIndex >= input.length) return 0;
  const fraction = inputPosition - lowerIndex;
  const lowerSample = input[lowerIndex]!;
  const upperSample = input[lowerIndex + 1] ?? 0;
  return lowerSample + (upperSample - lowerSample) * fraction;
}

/**
 * Render a mono point-source stem through direct sound and four first-order
 * image-source reflections. The input must already be a qualified mono stem;
 * this function deliberately does not choose how a stereo sample should be
 * collapsed.
 */
export function renderMonoFirstOrderRoom(
  input: Float32Array,
  sampleRate: number,
  room: RectangularRoom,
  source: SpatialPosition,
  listener: SpatialPosition,
): FirstOrderRoomRender {
  if (!Number.isFinite(sampleRate) || sampleRate < 2 * HIGH_BAND_CUTOFF_HZ) {
    throw new RangeError(`Sample rate must be finite and at least ${2 * HIGH_BAND_CUTOFF_HZ} Hz.`);
  }
  const paths = firstOrderReflectionPaths(room, source, listener);
  const directDistance = Math.hypot(source.x - listener.x, source.y - listener.y);
  const directAzimuth = Math.atan2(source.x - listener.x, source.y - listener.y);
  const directGain = 1 / Math.max(directDistance, MIN_DISTANCE_METERS);
  const lowpassHz = Math.min(LOW_BAND_CUTOFF_HZ, sampleRate * 0.2);
  const highpassHz = Math.min(HIGH_BAND_CUTOFF_HZ, sampleRate * 0.45);
  const filteredLength = input.length + Math.ceil(sampleRate * FILTER_TAIL_SECONDS);
  const paddedInput = new Float32Array(filteredLength);
  paddedInput.set(input);
  const lowBand = onePoleLowpass(paddedInput, sampleRate, lowpassHz);
  const lowAndMid = onePoleLowpass(paddedInput, sampleRate, highpassHz);
  const midBand = new Float32Array(filteredLength);
  const highBand = new Float32Array(filteredLength);
  for (let index = 0; index < filteredLength; index++) {
    midBand[index] = lowAndMid[index]! - lowBand[index]!;
    highBand[index] = paddedInput[index]! - lowAndMid[index]!;
  }

  const maxDelaySamples = Math.max(...paths.map((path) => path.delaySeconds * sampleRate));
  const outputLength = filteredLength + Math.ceil(maxDelaySamples) + 1;
  const left = new Float32Array(outputLength);
  const right = new Float32Array(outputLength);
  const directPan = panGains(directAzimuth);
  for (let index = 0; index < input.length; index++) {
    left[index] = input[index]! * directGain * directPan.left;
    right[index] = input[index]! * directGain * directPan.right;
  }

  for (const path of paths) {
    const delaySamples = path.delaySeconds * sampleRate;
    const lowGain = path.amplitudeGain.low;
    const midGain = path.amplitudeGain.mid;
    const highGain = path.amplitudeGain.high;
    for (let index = Math.floor(delaySamples); index < outputLength; index++) {
      const sample =
        delayedSample(lowBand, index, delaySamples) * lowGain +
        delayedSample(midBand, index, delaySamples) * midGain +
        delayedSample(highBand, index, delaySamples) * highGain;
      addPanned(left, right, index, sample, path.azimuthRadians, 1);
    }
  }
  return { left, right };
}
