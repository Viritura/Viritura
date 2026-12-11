import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as audio from "@viritura/audio";
import type { Sf2Synth } from "@viritura/audio";
import { RoomReflectionBus, planRoomReflections } from "./roomReflections";

function audioNode() {
  return {
    connect: vi.fn(),
    disconnect: vi.fn(),
    gain: { cancelScheduledValues: vi.fn(), setTargetAtTime: vi.fn() },
  };
}

function audioContext() {
  return {
    currentTime: 1,
    sampleRate: 48_000,
    createGain: vi.fn(audioNode),
  } as unknown as AudioContext;
}

const renderer = { node: audioNode(), update: vi.fn(), dispose: vi.fn() };

beforeEach(() => {
  vi.spyOn(audio, "createSparseReflectionRenderer").mockResolvedValue(
    renderer as unknown as audio.SparseReflectionRenderer,
  );
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.clearAllMocks();
  vi.useRealTimers();
});

describe("browser room reflection routing", () => {
  it("plans bounded, delayed first-order returns for the current stage positions", () => {
    const taps = planRoomReflections({ x: -3, y: 4 }, { x: 0, y: 1 });
    const energy = taps.reduce((sum, tap) => sum + tap.gain * tap.gain, 0);
    expect(taps).toHaveLength(5);
    expect(taps.every((tap) => tap.delaySeconds >= 0.001 && tap.delaySeconds < 0.2)).toBe(true);
    expect(Math.sqrt(energy)).toBeLessThanOrEqual(0.25);
  });

  it("routes every dry channel of a part through one sparse renderer", async () => {
    const context = audioContext();
    const bus = await RoomReflectionBus.create(context, { x: -3, y: 4 }, { x: 0, y: 1 });
    const synth = { connectDryChannel: vi.fn(), disconnectDryChannel: vi.fn() } as unknown as Sf2Synth;
    bus.connectChannel(synth, 4);
    bus.connectChannel(synth, 4);
    bus.connectChannel(synth, 5);
    expect(synth.connectDryChannel).toHaveBeenCalledTimes(2);
    expect(synth.connectDryChannel).toHaveBeenCalledWith(4, bus.input);
    expect(synth.connectDryChannel).toHaveBeenCalledWith(5, bus.input);
    expect(audio.createSparseReflectionRenderer).toHaveBeenCalledExactlyOnceWith(
      context,
      planRoomReflections({ x: -3, y: 4 }, { x: 0, y: 1 }),
    );
    expect(bus.input.connect).toHaveBeenCalledExactlyOnceWith(renderer.node);
    expect(renderer.node.connect).toHaveBeenCalledExactlyOnceWith(bus.output);
    bus.dispose();
    bus.dispose();
    expect(synth.disconnectDryChannel).toHaveBeenCalledTimes(2);
    expect(renderer.dispose).toHaveBeenCalledOnce();
    expect(bus.input.disconnect).toHaveBeenCalledOnce();
    expect(bus.output.disconnect).toHaveBeenCalledOnce();
  });

  it("coalesces position updates and leaves stationary playback off the main thread", async () => {
    vi.useFakeTimers();
    const bus = await RoomReflectionBus.create(audioContext(), { x: -3, y: 4 }, { x: 0, y: 1 });
    bus.update({ x: -3, y: 4 }, { x: 0, y: 1 });
    expect(vi.getTimerCount()).toBe(0);
    bus.update({ x: -2, y: 5 }, { x: 0, y: 1 });
    bus.update({ x: 2, y: 6 }, { x: 1, y: 2 });
    vi.advanceTimersByTime(25);
    expect(renderer.update).toHaveBeenCalledExactlyOnceWith(planRoomReflections({ x: 2, y: 6 }, { x: 1, y: 2 }));
    expect(vi.getTimerCount()).toBe(0);
    bus.dispose();
  });

  it("cancels a pending move when restored to the active position or disposed", async () => {
    vi.useFakeTimers();
    const bus = await RoomReflectionBus.create(audioContext(), { x: -3, y: 4 }, { x: 0, y: 1 });
    bus.update({ x: -2, y: 5 }, { x: 0, y: 1 });
    bus.update({ x: -3, y: 4 }, { x: 0, y: 1 });
    expect(vi.getTimerCount()).toBe(0);
    bus.update({ x: -2, y: 5 }, { x: 0, y: 1 });
    bus.dispose();
    vi.advanceTimersByTime(25);
    expect(renderer.update).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("applies a bounded level trim to the reflection return only", async () => {
    const context = audioContext();
    const bus = await RoomReflectionBus.create(context, { x: -3, y: 4 }, { x: 0, y: 1 });
    bus.setLevel(1.25);
    expect(bus.output.gain.setTargetAtTime).toHaveBeenCalledWith(1.25, context.currentTime, 0.02);
    bus.setLevel(2);
    expect(bus.output.gain.setTargetAtTime).toHaveBeenLastCalledWith(1.5, context.currentTime, 0.02);
    bus.setLevel(-1);
    expect(bus.output.gain.setTargetAtTime).toHaveBeenLastCalledWith(0, context.currentTime, 0.02);
    expect(() => bus.setLevel(Number.NaN)).toThrow(RangeError);
    bus.dispose();
  });

  it("reserves boost headroom even near room boundaries", () => {
    for (const source of [
      { x: 0, y: 8 },
      { x: 9.9, y: 8 },
      { x: 0, y: 1 },
      { x: -10, y: -14, z: 0 },
    ]) {
      const taps = planRoomReflections(source, { x: 0, y: 0 });
      expect(Math.hypot(...taps.map(({ gain }) => gain * 1.5))).toBeLessThanOrEqual(0.25 + 1e-12);
      expect(taps.every((tap) => tap.delaySeconds <= 0.2)).toBe(true);
    }
  });
});
