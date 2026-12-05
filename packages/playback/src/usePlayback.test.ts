import { describe, expect, it, vi } from "vitest";
import {
  dispatchPlayback,
  getPlaybackSnapshot,
  latestPlaybackActions,
  setPlaybackActions,
  subscribePlaybackStatus,
} from "./usePlayback";

describe("playback status subscription", () => {
  it("reports transport transitions without playhead or mixer updates", () => {
    const listener = vi.fn();
    const unsubscribe = subscribePlaybackStatus(listener);
    try {
      dispatchPlayback({ type: "SET_STATUS", status: "playing" });
      dispatchPlayback({ type: "SET_VOLUME", volume: 0.4 });
      dispatchPlayback({ type: "SET_STATUS", status: "playing" });
      dispatchPlayback({ type: "SET_STATUS", status: "stopped" });
    } finally {
      unsubscribe();
    }
    dispatchPlayback({ type: "SET_STATUS", status: "playing" });
    dispatchPlayback({ type: "SET_STATUS", status: "stopped" });
    expect(listener.mock.calls).toEqual([["playing"], ["stopped"]]);
  });
});

describe("latestPlaybackActions", () => {
  it("forwards to the most recently installed actions without changing identity", () => {
    const { previewNote } = latestPlaybackActions;
    const first = vi.fn();
    const second = vi.fn();
    const pitch = 60;
    const installed = getPlaybackSnapshot().actions;
    try {
      setPlaybackActions({ ...installed, previewNote: first });
      previewNote(pitch);
      setPlaybackActions({ ...installed, previewNote: second });
      previewNote(pitch);
    } finally {
      setPlaybackActions(installed);
    }
    expect(latestPlaybackActions.previewNote).toBe(previewNote);
    expect(first).toHaveBeenCalledTimes(1);
    expect(second).toHaveBeenCalledWith(pitch);
  });
});
