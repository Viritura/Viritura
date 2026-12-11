import { describe, expect, it } from "vitest";
import { estimateReverbTimeSeconds, prepareLateFieldImpulse } from "./lateField";

const SAMPLE_RATE = 8_000;

/** Deterministic exponentially decaying noise with a known 60 dB decay time. */
function decayingNoise(reverbTimeSeconds: number, seconds: number, seed: number): Float32Array {
  const output = new Float32Array(Math.round(seconds * SAMPLE_RATE));
  let state = seed;
  for (let index = 0; index < output.length; index++) {
    state = (state * 1_664_525 + 1_013_904_223) >>> 0;
    const noise = state / 2 ** 31 - 1;
    output[index] = noise * 10 ** ((-3 * index) / (reverbTimeSeconds * SAMPLE_RATE));
  }
  return output;
}

function energy(samples: Float32Array, from = 0): number {
  let sum = 0;
  for (let index = from; index < samples.length; index++) sum += samples[index]! * samples[index]!;
  return sum;
}

describe("late field impulse", () => {
  it("estimates reverberation time from a decaying recording", () => {
    const channels = [decayingNoise(1.6, 2, 1), decayingNoise(1.6, 2, 2)];
    expect(estimateReverbTimeSeconds({ channels }, SAMPLE_RATE)).toBeCloseTo(1.6, 1);
  });

  it("aligns the recorded direct sound to zero, removes early energy, and normalizes reverberant energy", () => {
    const predelay = 100;
    const channels = [1, 2].map((seed) => {
      const tail = decayingNoise(1, 1.5, seed);
      const recorded = new Float32Array(predelay + tail.length);
      recorded.set(
        tail.map((sample) => sample * 0.2),
        predelay,
      );
      recorded[predelay] = 1;
      return recorded;
    });
    const split = 0.05;
    const late = prepareLateFieldImpulse({ channels }, SAMPLE_RATE, split, 0.01);
    const splitSample = split * SAMPLE_RATE;

    expect(late.channels[0]).toHaveLength(channels[0]!.length - predelay);
    expect(late.channels.every((channel) => energy(channel.subarray(0, splitSample - 0.01 * SAMPLE_RATE)) === 0)).toBe(
      true,
    );
    const directWindow = Math.ceil(0.0025 * SAMPLE_RATE);
    const recordedReverberant = channels.reduce((sum, channel) => sum + energy(channel, predelay + directWindow), 0);
    const recordedLate = channels.reduce((sum, channel) => sum + energy(channel, predelay + splitSample), 0);
    const renderedLate = late.channels.reduce((sum, channel) => sum + energy(channel, splitSample), 0);
    expect(renderedLate).toBeCloseTo(recordedLate / recordedReverberant, 6);
    expect(late.channels[0]![splitSample]! / channels[0]![predelay + splitSample]!).toBeCloseTo(
      late.channels[1]![splitSample + 7]! / channels[1]![predelay + splitSample + 7]!,
      6,
    );
  });
});
