import { renderMonoFirstOrderRoom, type RectangularRoom, type SpatialPosition } from "@viritura/audio";

export const ROOM_BOUNDS = { xMin: 0, xMax: 10, yMin: 0, yMax: 8 };
const ABSORBING = { low: 1, mid: 1, high: 1 };
const DRY_ROOM: RectangularRoom = {
  bounds: ROOM_BOUNDS,
  absorption: { xMin: ABSORBING, xMax: ABSORBING, yMin: ABSORBING, yMax: ABSORBING },
};
const DEMO_ROOM: RectangularRoom = {
  bounds: ROOM_BOUNDS,
  absorption: {
    xMin: { low: 0.15, mid: 0.3, high: 0.55 },
    xMax: { low: 0.15, mid: 0.3, high: 0.55 },
    yMin: { low: 0.25, mid: 0.45, high: 0.7 },
    yMax: { low: 0.25, mid: 0.45, high: 0.7 },
  },
};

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

export function playRoomDemo(
  context: AudioContext,
  source: SpatialPosition,
  listener: SpatialPosition,
  reflections: boolean,
): AudioBufferSourceNode {
  const { sampleRate } = context;
  const { left, right } = renderMonoFirstOrderRoom(
    pluckedPhrase(sampleRate),
    sampleRate,
    reflections ? DEMO_ROOM : DRY_ROOM,
    source,
    listener,
  );
  const buffer = context.createBuffer(2, left.length, sampleRate);
  buffer.getChannelData(0).set(left);
  buffer.getChannelData(1).set(right);
  const node = context.createBufferSource();
  node.buffer = buffer;
  node.connect(context.destination);
  node.onended = () => node.disconnect();
  node.start();
  return node;
}
