import { describe, expect, it, vi } from "vitest";
import type { Sf2Synth } from "@viritura/audio";
import { RoomReflectionBus, planRoomReflections } from "./roomReflections";

function audioNode() {
  return {
    connect: vi.fn(),
    disconnect: vi.fn(),
    gain: {
      value: 1,
      cancelScheduledValues: vi.fn(),
      setValueAtTime: vi.fn(),
      setTargetAtTime: vi.fn(),
      linearRampToValueAtTime: vi.fn(),
    },
    normalize: true,
    buffer: null as AudioBuffer | null,
  };
}

function audioContext() {
  const nodes = {
    splitters: [] as ReturnType<typeof audioNode>[],
    mergers: [] as ReturnType<typeof audioNode>[],
    convolvers: [] as ReturnType<typeof audioNode>[],
  };
  return {
    currentTime: 1,
    sampleRate: 48_000,
    createGain: vi.fn(audioNode),
    createChannelSplitter: vi.fn(() => {
      const node = audioNode();
      nodes.splitters.push(node);
      return node;
    }),
    createChannelMerger: vi.fn(() => {
      const node = audioNode();
      nodes.mergers.push(node);
      return node;
    }),
    createConvolver: vi.fn(() => {
      const node = audioNode();
      nodes.convolvers.push(node);
      return node;
    }),
    createBuffer: vi.fn((_channels: number, length: number) => ({
      getChannelData: () => new Float32Array(length),
    })),
    nodes,
  } as unknown as AudioContext & { nodes: typeof nodes };
}

describe("browser room reflection routing", () => {
  it("plans bounded, delayed first-order returns for the current stage positions", () => {
    const taps = planRoomReflections({ x: -3, y: 4 }, { x: 0, y: 1 });
    const energy = taps.reduce((sum, tap) => sum + tap.gain * tap.gain, 0);

    expect(taps).toHaveLength(5);
    expect(taps.every((tap) => tap.delaySeconds >= 0.001)).toBe(true);
    expect(Math.sqrt(energy)).toBeLessThanOrEqual(0.25);
  });

  it("routes dry channel taps only through delayed opposite-ear outputs", () => {
    const context = audioContext();
    const bus = new RoomReflectionBus(context, { x: -3, y: 4 }, { x: 0, y: 1 });
    const synth = {
      connectDryChannel: vi.fn(),
      disconnectDryChannel: vi.fn(),
    } as unknown as Sf2Synth;

    bus.connectChannel(synth, 4);
    bus.connectChannel(synth, 4);

    expect(synth.connectDryChannel).toHaveBeenCalledExactlyOnceWith(4, bus.input);
    expect(bus.input.connect).toHaveBeenCalledExactlyOnceWith(context.nodes.splitters[0]);

    const [leftToRight, rightToLeft] = context.nodes.convolvers;
    const [firstMerger] = context.nodes.mergers;
    expect(leftToRight!.normalize).toBe(false);
    expect(rightToLeft!.normalize).toBe(false);
    expect(leftToRight!.connect).toHaveBeenCalledWith(firstMerger, 0, 1);
    expect(rightToLeft!.connect).toHaveBeenCalledWith(firstMerger, 0, 0);

    bus.dispose();
    expect(synth.disconnectDryChannel).toHaveBeenCalledExactlyOnceWith(4, bus.input);
  });

  it("applies a bounded level trim to the reflection return only", () => {
    const context = audioContext();
    const bus = new RoomReflectionBus(context, { x: -3, y: 4 }, { x: 0, y: 1 });

    bus.setLevel(1.25);
    expect(bus.output.gain.setTargetAtTime).toHaveBeenCalledWith(1.25, context.currentTime, 0.02);
    bus.setLevel(2);
    expect(bus.output.gain.setTargetAtTime).toHaveBeenLastCalledWith(1.5, context.currentTime, 0.02);
    bus.setLevel(-1);
    expect(bus.output.gain.setTargetAtTime).toHaveBeenLastCalledWith(0, context.currentTime, 0.02);
    expect(() => bus.setLevel(Number.NaN)).toThrow(RangeError);

    bus.dispose();
  });

  it("leaves boost headroom for typical stage seats and positions near a wall", () => {
    const listener = { x: 0, y: 0 };
    for (const source of [
      { x: 0, y: 8 },
      { x: 9.9, y: 8 },
      { x: 0, y: 1 },
    ]) {
      const taps = planRoomReflections(source, listener);
      const boostedRms = Math.hypot(...taps.map(({ gain }) => gain * 1.5));
      expect(boostedRms).toBeLessThanOrEqual(0.25 + 1e-12);
    }
  });
});
