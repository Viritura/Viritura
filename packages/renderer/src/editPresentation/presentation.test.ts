import { afterEach, describe, expect, it, vi } from "vitest";
import { afterNextPaint, beginEditPresentation, whenEditsPresented } from "./index";

afterEach(() => vi.unstubAllGlobals());

describe("edit presentation", () => {
  it("holds background work through coalesced edits and supports cancellation", () => {
    const first = beginEditPresentation();
    const second = beginEditPresentation();
    const work = vi.fn();
    const cancelled = vi.fn();
    whenEditsPresented(work);
    whenEditsPresented(cancelled)();
    first();
    expect(work).not.toHaveBeenCalled();
    second();
    first();
    expect(work).toHaveBeenCalledOnce();
    expect(cancelled).not.toHaveBeenCalled();
  });

  it("posts publication in a task after rAF, not its microtask flush", () => {
    let frame!: FrameRequestCallback;
    let message!: () => void;
    const close = vi.fn();
    vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) => {
      frame = callback;
    });
    vi.stubGlobal(
      "MessageChannel",
      class {
        port1 = {
          set onmessage(callback: () => void) {
            message = callback;
          },
          close,
        };
        port2 = { postMessage: vi.fn(), close };
      },
    );
    const publish = vi.fn();
    afterNextPaint(publish);
    expect(publish).not.toHaveBeenCalled();
    frame(0);
    expect(publish).not.toHaveBeenCalled();
    message();
    expect(publish).toHaveBeenCalledOnce();
    expect(close).toHaveBeenCalledTimes(2);
  });
});
