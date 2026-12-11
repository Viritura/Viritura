import {
  earlyReflectionWindowSeconds,
  lateFieldGain,
  prepareLateFieldImpulse,
  REVERB_PRESETS,
  renderMonoFirstOrderRoom,
  type RectangularRoom,
  type RoomPosition,
  type WallAbsorption,
} from "@viritura/audio";

export type RoomDemoMode = "direct" | "early" | "hall";

export interface RoomSize {
  width: number;
  depth: number;
  height: number;
}

/** Positions stay this far from walls and the ceiling so every path remains distinct. */
export const ROOM_MARGIN_METERS = 0.5;
export const HALL_PRESETS = REVERB_PRESETS.filter((preset) => preset.url !== "");

const ABSORBING: WallAbsorption = { low: 1, mid: 1, high: 1 };
const SIDE_WALL: WallAbsorption = { low: 0.15, mid: 0.3, high: 0.55 };
const END_WALL: WallAbsorption = { low: 0.25, mid: 0.45, high: 0.7 };
// Concert-hall ceilings and canopies are hard and reflective, losing mostly treble.
const CEILING: WallAbsorption = { low: 0.1, mid: 0.2, high: 0.35 };

function demoRoom(size: RoomSize, reflective: boolean): RectangularRoom {
  const wall = (absorption: WallAbsorption) => (reflective ? absorption : ABSORBING);
  return {
    bounds: { xMin: 0, xMax: size.width, yMin: 0, yMax: size.depth },
    absorption: { xMin: wall(SIDE_WALL), xMax: wall(SIDE_WALL), yMin: wall(END_WALL), yMax: wall(END_WALL) },
    ceiling: { heightMeters: size.height, absorption: wall(CEILING) },
  };
}

export function clampToRoom(position: Required<RoomPosition>, size: RoomSize): Required<RoomPosition> {
  const clamp = (value: number, max: number) => Math.min(max - ROOM_MARGIN_METERS, Math.max(ROOM_MARGIN_METERS, value));
  return { x: clamp(position.x, size.width), y: clamp(position.y, size.depth), z: clamp(position.z, size.height) };
}

function pluckedPhrase(sampleRate: number): Float32Array {
  const samples = new Float32Array(Math.ceil(sampleRate * 1.65));
  for (const [onset, frequency] of [
    [0, 392],
    [0.32, 523.25],
    [0.64, 659.25],
    [0.96, 783.99],
  ] as const) {
    const start = Math.round(onset * sampleRate);
    for (let index = start; index < samples.length; index++) {
      const time = (index - start) / sampleRate;
      const phase = 2 * Math.PI * frequency * time;
      const envelope = Math.min(time / 0.002, 1) * Math.exp(-22 * time);
      samples[index]! += 0.12 * envelope * (Math.sin(phase) + 0.4 * Math.sin(2 * phase) + 0.25 * Math.sin(5 * phase));
    }
  }
  return samples;
}

const hallImpulses = new WeakMap<BaseAudioContext, Map<string, Promise<AudioBuffer>>>();

function loadHallImpulse(context: BaseAudioContext, presetId: string): Promise<AudioBuffer> {
  const preset = HALL_PRESETS.find((candidate) => candidate.id === presetId);
  if (!preset) return Promise.reject(new Error(`Unknown hall "${presetId}".`));
  let cache = hallImpulses.get(context);
  if (!cache) hallImpulses.set(context, (cache = new Map()));
  let pending = cache.get(presetId);
  if (!pending) {
    pending = (async () => {
      const response = await fetch(`${import.meta.env.BASE_URL}${preset.url}`);
      if (!response.ok) throw new Error(`Could not load ${preset.name} (HTTP ${response.status}).`);
      return context.decodeAudioData(await response.arrayBuffer());
    })();
    cache.set(presetId, pending);
    pending.catch(() => cache.delete(presetId));
  }
  return pending;
}

function stereoBuffer(context: BaseAudioContext, left: Float32Array, right: Float32Array): AudioBuffer {
  const buffer = context.createBuffer(2, left.length, context.sampleRate);
  buffer.getChannelData(0).set(left);
  buffer.getChannelData(1).set(right);
  return buffer;
}

/**
 * Add the hall recording's late tail to the geometric direct and early sound.
 * The tail's send is the same for every position; only the room volume and
 * the recording's decay time set its level.
 */
async function withLateField(
  context: BaseAudioContext,
  input: Float32Array,
  early: AudioBuffer,
  room: RectangularRoom,
  hallId: string,
): Promise<AudioBuffer> {
  const recorded = await loadHallImpulse(context, hallId);
  const { sampleRate } = context;
  const channels = Array.from({ length: Math.min(2, recorded.numberOfChannels) }, (_, channel) =>
    recorded.getChannelData(channel),
  );
  const late = prepareLateFieldImpulse({ channels }, sampleRate, earlyReflectionWindowSeconds(room));
  const tailLength = late.channels[0]!.length;
  const offline = new OfflineAudioContext(2, Math.max(early.length, input.length + tailLength), sampleRate);

  const earlySource = offline.createBufferSource();
  earlySource.buffer = early;
  earlySource.connect(offline.destination);

  const tail = offline.createBuffer(late.channels.length, tailLength, sampleRate);
  late.channels.forEach((channel, index) => tail.getChannelData(index).set(channel));
  const convolver = offline.createConvolver();
  convolver.normalize = false;
  convolver.buffer = tail;
  const send = offline.createGain();
  send.gain.value = lateFieldGain(room, late.reverbTimeSeconds);
  const dry = offline.createBuffer(1, input.length, sampleRate);
  dry.getChannelData(0).set(input);
  const drySource = offline.createBufferSource();
  drySource.buffer = dry;
  drySource.connect(send).connect(convolver).connect(offline.destination);

  earlySource.start();
  drySource.start();
  return offline.startRendering();
}

export async function renderRoomDemo(
  context: BaseAudioContext,
  mode: RoomDemoMode,
  size: RoomSize,
  source: RoomPosition,
  listener: RoomPosition,
  hallId: string,
): Promise<AudioBuffer> {
  const input = pluckedPhrase(context.sampleRate);
  const room = demoRoom(size, mode !== "direct");
  const { left, right } = renderMonoFirstOrderRoom(input, context.sampleRate, room, source, listener);
  const early = stereoBuffer(context, left, right);
  return mode === "hall" ? withLateField(context, input, early, room, hallId) : early;
}

export function playBuffer(context: AudioContext, buffer: AudioBuffer): AudioBufferSourceNode {
  const node = context.createBufferSource();
  node.buffer = buffer;
  node.connect(context.destination);
  node.onended = () => node.disconnect();
  node.start();
  return node;
}
