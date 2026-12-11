import { afterEach, describe, expect, it, vi } from "vitest";
import { createSparseReflectionRenderer } from "./sparseReflections";

const taps = [{ delaySeconds: 0.01, gain: 0.1 }];

function device() {
  const addModule = vi.fn().mockResolvedValue(undefined);
  const node = {
    port: { postMessage: vi.fn(), close: vi.fn() },
    disconnect: vi.fn(),
  };
  const createNode = vi.fn(function () {
    return node;
  });
  vi.stubGlobal("AudioWorkletNode", createNode);
  return {
    context: { audioWorklet: { addModule } } as unknown as BaseAudioContext,
    node,
    addModule,
    createNode,
  };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("sparse reflection renderer", () => {
  it("shares registration across parts and validates updates before posting", async () => {
    const { context, addModule, createNode, node } = device();
    const [first, second] = await Promise.all([
      createSparseReflectionRenderer(context, taps),
      createSparseReflectionRenderer(context, taps),
    ]);
    expect(addModule).toHaveBeenCalledExactlyOnceWith("/sounds/viritura-room-reflections.js");
    expect(createNode).toHaveBeenCalledTimes(2);
    first.update([{ delaySeconds: 0.02, gain: 0.2 }]);
    expect(node.port.postMessage).toHaveBeenCalledWith({
      type: "taps",
      taps: [{ delaySeconds: 0.02, gain: 0.2 }],
    });
    expect(() => first.update([{ delaySeconds: Infinity, gain: 0.1 }])).toThrow(RangeError);
    expect(() => first.update([{ delaySeconds: 0.3, gain: 0.1 }])).toThrow(RangeError);
    first.dispose();
    first.dispose();
    first.update(taps);
    expect(node.port.postMessage).toHaveBeenCalledTimes(2);
    expect(node.port.postMessage).toHaveBeenLastCalledWith({ type: "dispose" });
    expect(node.port.close).toHaveBeenCalledOnce();
    expect(node.disconnect).toHaveBeenCalledOnce();
    second.dispose();
  });

  it("reports failed registration and permits retry instead of falling back silently", async () => {
    const { context, addModule, createNode } = device();
    addModule.mockRejectedValueOnce(new Error("network error"));
    await expect(createSparseReflectionRenderer(context, taps)).rejects.toThrow("Failed to load room reflection");
    expect(createNode).not.toHaveBeenCalled();
    await createSparseReflectionRenderer(context, taps);
    expect(addModule).toHaveBeenCalledTimes(2);
    expect(createNode).toHaveBeenCalledOnce();
  });
});
