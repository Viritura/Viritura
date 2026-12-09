import {
  DEFAULT_ROOM_HEIGHT_METERS,
  directPath,
  firstOrderReflectionPaths,
  type RectangularRoom,
  type RoomPosition,
} from "@viritura/audio";
import type { Sf2Synth } from "@viritura/audio";

const REFLECTION_RMS_LIMIT = 0.25;
const MAX_ROOM_REFLECTION_LEVEL = 1.5;
const MIN_REFLECTION_DELAY_SECONDS = 0.001;
const CROSSFADE_SECONDS = 0.02;
const UPDATE_INTERVAL_MS = 25;

const PLAYBACK_ROOM: RectangularRoom = {
  bounds: { xMin: -10, xMax: 10, yMin: -14, yMax: 16 },
  absorption: {
    xMin: { low: 0.15, mid: 0.3, high: 0.55 },
    xMax: { low: 0.15, mid: 0.3, high: 0.55 },
    yMin: { low: 0.25, mid: 0.45, high: 0.7 },
    yMax: { low: 0.25, mid: 0.45, high: 0.7 },
  },
  ceiling: {
    heightMeters: 15,
    absorption: { low: 0.1, mid: 0.2, high: 0.35 },
  },
};

export interface ReflectionTap {
  delaySeconds: number;
  gain: number;
}

export function clampRoomReflectionLevel(level: number): number {
  if (!Number.isFinite(level)) throw new RangeError("Room reflection level must be finite.");
  return Math.max(0, Math.min(MAX_ROOM_REFLECTION_LEVEL, level));
}

interface ReflectionBank {
  leftToRight: ConvolverNode;
  rightToLeft: ConvolverNode;
  merger: ChannelMergerNode;
  gain: GainNode;
}

export function planRoomReflections(source: RoomPosition, listener: RoomPosition): ReflectionTap[] {
  const directDistance = Math.max(directPath(PLAYBACK_ROOM, source, listener).distanceMeters, 1);
  const paths = firstOrderReflectionPaths(PLAYBACK_ROOM, source, listener);
  const taps = paths.map((path) => ({
    delaySeconds: Math.max(path.delaySeconds, MIN_REFLECTION_DELAY_SECONDS),
    gain: (directDistance * (path.amplitudeGain.low + path.amplitudeGain.mid + path.amplitudeGain.high)) / 3,
  }));
  const totalRms = Math.sqrt(taps.reduce((sum, tap) => sum + tap.gain * tap.gain, 0));
  // Reserve headroom so the entire trim range is usable without exceeding the cap.
  const baseLimit = REFLECTION_RMS_LIMIT / MAX_ROOM_REFLECTION_LEVEL;
  const scale = totalRms > baseLimit ? baseLimit / totalRms : 1;
  return taps.map((tap) => ({ ...tap, gain: tap.gain * scale }));
}

function reflectionImpulse(context: AudioContext, taps: readonly ReflectionTap[]): AudioBuffer {
  const sampleCount = Math.max(1, ...taps.map((tap) => Math.ceil(tap.delaySeconds * context.sampleRate) + 2));
  const impulse = context.createBuffer(1, sampleCount, context.sampleRate);
  const samples = impulse.getChannelData(0);
  for (const tap of taps) {
    const position = tap.delaySeconds * context.sampleRate;
    const first = Math.floor(position);
    const fraction = position - first;
    samples[first]! += tap.gain * (1 - fraction);
    samples[first + 1]! += tap.gain * fraction;
  }
  return impulse;
}

function createBank(context: AudioContext, splitter: ChannelSplitterNode, output: GainNode): ReflectionBank {
  const leftToRight = context.createConvolver();
  const rightToLeft = context.createConvolver();
  leftToRight.normalize = false;
  rightToLeft.normalize = false;

  const merger = context.createChannelMerger(2);
  leftToRight.connect(merger, 0, 1);
  rightToLeft.connect(merger, 0, 0);

  const gain = context.createGain();
  merger.connect(gain);
  gain.connect(output);

  splitter.connect(leftToRight, 0);
  splitter.connect(rightToLeft, 1);
  return { leftToRight, rightToLeft, merger, gain };
}

/**
 * Adds only delayed cross-ear returns from isolated dry channel taps.
 * The existing summed synth output remains the direct signal.
 */
export class RoomReflectionBus {
  readonly input: GainNode;
  readonly output: GainNode;

  private readonly splitter: ChannelSplitterNode;
  private readonly banks: [ReflectionBank, ReflectionBank];
  private readonly channels = new Map<Sf2Synth, Set<number>>();
  private activeBank = 0;
  private source: RoomPosition;
  private listener: RoomPosition;
  private pendingScene: { source: RoomPosition; listener: RoomPosition } | undefined;
  private updateTimer: ReturnType<typeof setTimeout> | undefined;
  private disposed = false;

  constructor(
    private readonly context: AudioContext,
    source: RoomPosition,
    listener: RoomPosition,
  ) {
    this.source = { ...source, z: source.z ?? DEFAULT_ROOM_HEIGHT_METERS };
    this.listener = { ...listener, z: listener.z ?? DEFAULT_ROOM_HEIGHT_METERS };
    this.input = context.createGain();
    this.output = context.createGain();
    this.splitter = context.createChannelSplitter(2);
    this.input.connect(this.splitter);

    this.banks = [createBank(context, this.splitter, this.output), createBank(context, this.splitter, this.output)];
    const impulse = reflectionImpulse(context, planRoomReflections(this.source, this.listener));
    for (const [index, bank] of this.banks.entries()) {
      bank.leftToRight.buffer = impulse;
      bank.rightToLeft.buffer = impulse;
      bank.gain.gain.value = index === this.activeBank ? 1 : 0;
    }
  }

  connectChannel(synth: Sf2Synth, channel: number): void {
    if (this.disposed) throw new Error("Cannot connect a channel to a disposed room-reflection bus.");
    const channels = this.channels.get(synth) ?? new Set<number>();
    if (channels.has(channel)) return;
    synth.connectDryChannel(channel, this.input);
    channels.add(channel);
    this.channels.set(synth, channels);
  }

  setLevel(level: number): void {
    if (this.disposed) return;
    const now = this.context.currentTime;
    const gain = clampRoomReflectionLevel(level);
    this.output.gain.cancelScheduledValues(now);
    this.output.gain.setTargetAtTime(gain, now, 0.02);
  }

  update(source: RoomPosition, listener: RoomPosition): void {
    if (this.disposed) return;
    const nextSource = { ...source, z: source.z ?? DEFAULT_ROOM_HEIGHT_METERS };
    const nextListener = { ...listener, z: listener.z ?? DEFAULT_ROOM_HEIGHT_METERS };
    if (
      nextSource.x === this.source.x &&
      nextSource.y === this.source.y &&
      nextSource.z === this.source.z &&
      nextListener.x === this.listener.x &&
      nextListener.y === this.listener.y &&
      nextListener.z === this.listener.z
    ) {
      return;
    }
    this.pendingScene = { source: nextSource, listener: nextListener };
    if (this.updateTimer !== undefined) return;

    this.updateTimer = setTimeout(() => {
      this.updateTimer = undefined;
      const scene = this.pendingScene;
      this.pendingScene = undefined;
      if (!scene || this.disposed) return;

      const now = this.context.currentTime;
      const incomingIndex = 1 - this.activeBank;
      const incoming = this.banks[incomingIndex]!;
      const outgoing = this.banks[this.activeBank]!;
      const impulse = reflectionImpulse(this.context, planRoomReflections(scene.source, scene.listener));
      incoming.leftToRight.buffer = impulse;
      incoming.rightToLeft.buffer = impulse;
      incoming.gain.gain.cancelScheduledValues(now);
      incoming.gain.gain.setValueAtTime(0, now);
      incoming.gain.gain.linearRampToValueAtTime(1, now + CROSSFADE_SECONDS);
      outgoing.gain.gain.cancelScheduledValues(now);
      outgoing.gain.gain.setValueAtTime(1, now);
      outgoing.gain.gain.linearRampToValueAtTime(0, now + CROSSFADE_SECONDS);
      this.activeBank = incomingIndex;
      this.source = scene.source;
      this.listener = scene.listener;
    }, UPDATE_INTERVAL_MS);
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    if (this.updateTimer !== undefined) clearTimeout(this.updateTimer);
    for (const [synth, channels] of this.channels) {
      for (const channel of channels) synth.disconnectDryChannel(channel, this.input);
    }
    this.channels.clear();
    for (const bank of this.banks) {
      bank.leftToRight.disconnect();
      bank.rightToLeft.disconnect();
      bank.merger.disconnect();
      bank.gain.disconnect();
    }
    this.input.disconnect();
    this.splitter.disconnect();
    this.output.disconnect();
  }
}
