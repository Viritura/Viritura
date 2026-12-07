import { afterEach, describe, expect, it, vi } from "vitest";
import { getEditorWindowPresence } from "./editorWindows";

function workerRespondingWith(value: unknown): ServiceWorker {
  return {
    postMessage: vi.fn((_message: unknown, ports: MessagePort[]) => ports[0]?.postMessage(value)),
  } as ServiceWorker;
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("editor window presence", () => {
  it.each([
    [1, "only"],
    [2, "other"],
    [null, "unknown"],
    [0, "unknown"],
  ] as const)("interprets a worker count of %s as %s", async (count, expected) => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    expect(await getEditorWindowPresence(workerRespondingWith(count))).toBe(expected);
  });

  it("falls back safely when the worker cannot respond", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    vi.useFakeTimers();
    const worker = {
      postMessage: vi.fn((_message: unknown, ports: MessagePort[]) => ports[0]?.close()),
    } as ServiceWorker;
    const presence = getEditorWindowPresence(worker);
    await vi.advanceTimersByTimeAsync(5_000);
    expect(await presence).toBe("unknown");
  });

  it("falls back safely when no worker is available", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    expect(await getEditorWindowPresence(undefined)).toBe("unknown");
  });

  it("falls back safely when a message channel cannot be created", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    vi.stubGlobal(
      "MessageChannel",
      class {
        constructor() {
          throw new Error("Channel unavailable");
        }
      },
    );
    expect(await getEditorWindowPresence(workerRespondingWith(1))).toBe("unknown");
  });
});
