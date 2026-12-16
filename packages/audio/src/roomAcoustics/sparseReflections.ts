import { MAX_REFLECTION_DELAY_SECONDS, MAX_REFLECTION_TAPS, REFLECTION_PROCESSOR_NAME } from "./reflectionWorklet";

export interface ReflectionTap {
  delaySeconds: number;
  gain: number;
}

export interface SparseReflectionRenderer {
  readonly node: AudioNode;
  update(taps: readonly ReflectionTap[]): void;
  dispose(): void;
}

const registrations = new WeakMap<BaseAudioContext, Promise<void>>();

function validateTaps(taps: readonly ReflectionTap[]): void {
  if (
    taps.length > MAX_REFLECTION_TAPS ||
    taps.some(
      ({ delaySeconds, gain }) =>
        !Number.isFinite(delaySeconds) ||
        delaySeconds < 0 ||
        delaySeconds > MAX_REFLECTION_DELAY_SECONDS ||
        !Number.isFinite(gain) ||
        gain < 0,
    )
  ) {
    throw new RangeError("Invalid room reflection taps");
  }
}

export async function createSparseReflectionRenderer(
  context: BaseAudioContext,
  taps: readonly ReflectionTap[],
): Promise<SparseReflectionRenderer> {
  validateTaps(taps);
  let registration = registrations.get(context);
  if (!registration) {
    const baseUrl = (import.meta as { env?: { BASE_URL?: string } }).env?.BASE_URL ?? "/";
    const workletUrl = `${baseUrl}sounds/viritura-room-reflections.js`;
    registration = context.audioWorklet.addModule(workletUrl).catch((error: unknown) => {
      registrations.delete(context);
      throw new Error(`Failed to load room reflection worklet ${workletUrl}`, { cause: error });
    });
    registrations.set(context, registration);
  }
  await registration;
  const node = new AudioWorkletNode(context, REFLECTION_PROCESSOR_NAME, {
    numberOfInputs: 1,
    numberOfOutputs: 1,
    outputChannelCount: [2],
    channelCount: 2,
    channelCountMode: "explicit",
    processorOptions: { taps },
  });
  node.onprocessorerror = (event) => {
    console.error("[Audio] Room reflection processor failed:", event);
  };
  let disposed = false;
  return {
    node,
    update(next) {
      if (disposed) return;
      validateTaps(next);
      node.port.postMessage({ type: "taps", taps: next });
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      node.port.postMessage({ type: "dispose" });
      node.port.close();
      node.disconnect();
    },
  };
}
