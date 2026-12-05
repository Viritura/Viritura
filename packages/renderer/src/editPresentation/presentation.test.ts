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

  describe("without a painted frame", () => {
    // Mirrors updateScore: publish, then finish the edit's presentation.
    function editPublishedAfterPaint() {
      const publish = vi.fn();
      const regenerate = vi.fn();
      const finishPresentation = beginEditPresentation();
      whenEditsPresented(regenerate);
      afterNextPaint(() => {
        try {
          publish();
        } finally {
          finishPresentation();
        }
      });
      return { publish, regenerate };
    }

    it("publishes and finishes presentation in a hidden document", async () => {
      vi.stubGlobal("requestAnimationFrame", vi.fn());
      vi.stubGlobal("document", { visibilityState: "hidden" });
      const { publish, regenerate } = editPublishedAfterPaint();

      await vi.waitFor(() => expect(regenerate).toHaveBeenCalledOnce());
      expect(publish).toHaveBeenCalledOnce();
      expect(requestAnimationFrame).not.toHaveBeenCalled();
    });

    it("publishes once after a timeout when a visible document stalls frames", () => {
      vi.useFakeTimers();
      try {
        let frame!: FrameRequestCallback;
        vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) => {
          frame = callback;
        });
        vi.stubGlobal("document", { visibilityState: "visible" });
        const { publish, regenerate } = editPublishedAfterPaint();

        vi.advanceTimersByTime(99);
        expect(publish).not.toHaveBeenCalled();
        vi.advanceTimersByTime(1);
        expect(publish).toHaveBeenCalledOnce();
        expect(regenerate).toHaveBeenCalledOnce();

        frame(0);
        vi.runAllTimers();
        expect(publish).toHaveBeenCalledOnce();
      } finally {
        vi.useRealTimers();
      }
    });
  });
});
