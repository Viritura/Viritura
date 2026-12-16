import { createContext, runInContext } from "node:vm";
import { describe, expect, it, vi } from "vitest";
import { buildReflectionWorklet } from "./reflectionWorklet";
import type { ReflectionTap } from "./sparseReflections";

interface Processor {
  process(input: Float32Array[][], output: Float32Array[][]): boolean;
}

function harness(taps: ReflectionTap[]) {
  const port = {
    onmessage: null as ((event: { data: unknown }) => void) | null,
    close: vi.fn(),
  };
  let Constructor: (new (options: object) => Processor) | undefined;
  runInContext(
    buildReflectionWorklet(),
    createContext({
      sampleRate: 48_000,
      AudioWorkletProcessor: class {
        port = port;
      },
      registerProcessor: (_name: string, processor: typeof Constructor) => {
        Constructor = processor;
      },
    }),
  );
  if (!Constructor) throw new Error("Reflection processor was not registered");
  const processor = new Constructor({ processorOptions: { taps } });
  return {
    port,
    update(next: ReflectionTap[]) {
      port.onmessage?.({ data: { type: "taps", taps: next } });
    },
    render(input: Float32Array[]) {
      const output = [new Float32Array(128), new Float32Array(128)];
      const alive = processor.process([input], [output]);
      return { output, alive };
    },
  };
}

describe("sparse reflection worklet", () => {
  it("preserves fractional cross-ear delays, history wrap, and tails after silent input", () => {
    const taps = [
      { delaySeconds: 100.25 / 48_000, gain: 0.125 },
      { delaySeconds: 0.15, gain: 0.25 },
    ];
    const processor = harness(taps);
    const channels = [new Float32Array(256 * 128), new Float32Array(256 * 128)];
    for (let frame = 0; frame < 240 * 128; frame++) {
      channels[0]![frame] = Math.sin(frame * 0.1);
      channels[1]![frame] = Math.cos(frame * 0.07);
    }
    let tailPeak = 0;
    for (let block = 0; block < 256; block++) {
      const offset = block * 128;
      const input = block < 240 ? channels.map((channel) => channel.subarray(offset, offset + 128)) : [];
      const { output, alive } = processor.render(input);
      expect(alive).toBe(true);
      for (let channel = 0; channel < 2; channel++) {
        for (let frame = 0; frame < 128; frame++) {
          let expected = 0;
          for (const tap of taps) {
            const delay = tap.delaySeconds * 48_000;
            const first = Math.floor(delay);
            const fraction = delay - first;
            const source = channels[1 - channel]!;
            const index = offset + frame - first;
            expected +=
              (source[index] ?? 0) * Math.fround(tap.gain * (1 - fraction)) +
              (source[index - 1] ?? 0) * Math.fround(tap.gain * fraction);
          }
          expect(Math.abs(output[channel]![frame]! - expected)).toBeLessThan(1e-7);
          if (block >= 240) tailPeak = Math.max(tailPeak, Math.abs(output[channel]![frame]!));
        }
      }
    }
    expect(tailPeak).toBeGreaterThan(0.1);
  });

  it("finishes each audio-clock crossfade before taking the latest queued target", () => {
    const tap = (gain: number) => [{ delaySeconds: 1 / 48_000, gain }];
    const processor = harness(tap(0.2));
    const input = [new Float32Array(128).fill(1), new Float32Array(128).fill(1)];
    processor.render(input);
    processor.update(tap(0.4));
    let rendered = processor.render(input).output[0]!;
    expect(rendered[0]).toBeCloseTo(0.2);
    expect(rendered[127]).toBeCloseTo(0.2 + (0.2 * 127) / 960);
    processor.update(tap(0.6));
    processor.update(tap(0.8));
    for (let block = 1; block < 8; block++) rendered = processor.render(input).output[0]!;
    expect(rendered[127]).toBeCloseTo(0.4);
    rendered = processor.render(input).output[0]!;
    expect(rendered[0]).toBeCloseTo(0.4);
    expect(rendered[127]).toBeCloseTo(0.4 + (0.4 * 127) / 960);
  });

  it("closes its port and retires the processor on disposal", () => {
    const processor = harness([]);
    processor.port.onmessage?.({ data: { type: "dispose" } });
    expect(processor.port.close).toHaveBeenCalledOnce();
    expect(processor.port.onmessage).toBeNull();
    expect(processor.render([]).alive).toBe(false);
  });
});
