import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render } from "@testing-library/react";
import { createStore } from "zustand/vanilla";
import type { Score } from "@viritura/core";

const hoisted = vi.hoisted(() => ({
  remoteListener: null as ((mnxJson: string, patches?: readonly unknown[]) => void) | null,
  session: null as unknown,
  docStore: null as unknown,
}));

vi.mock("@viritura/format", () => ({
  parseMnx: (raw: unknown) => raw as Score,
}));

vi.mock("./liveSessionStore", () => ({
  useLiveSessionStore: (selector: (s: { session: unknown }) => unknown) => selector({ session: hoisted.session }),
}));

vi.mock("../store/DocumentContext", () => ({
  useDocumentStoreApi: () => hoisted.docStore,
}));

import { useLiveBridge } from "./useLiveBridge";

function BridgeHost() {
  useLiveBridge();
  return null;
}

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  hoisted.remoteListener = null;
  hoisted.session = null;
  hoisted.docStore = null;
});

describe("useLiveBridge documentGeneration preservation", () => {
  it("applies subsequent voice-content updates through the patch path", async () => {
    const loadScore = vi.fn(
      (score: Score, _fileName?: string, mnxJson?: string, preserveDocumentGeneration = false) => {
        store.setState((prev) => ({
          score,
          mnxJson: mnxJson ?? prev.mnxJson,
          documentGeneration: prev.documentGeneration + (preserveDocumentGeneration ? 0 : 1),
        }));
      },
    );

    const applyRemotePatches = vi.fn(() => true);
    const store = createStore(() => ({
      score: null as Score | null,
      mnxJson: "",
      fileName: "shared.mnx",
      documentGeneration: 0,
      lastCommittedPatches: [] as readonly unknown[],
      loadScore,
      applyRemotePatches,
    }));

    hoisted.docStore = store;
    const bridge = {
      getMnxJson: vi.fn(() => ""),
      getHostClientId: () => 1,
      setMnxJson: vi.fn(),
      applyPatches: vi.fn(),
      onRemoteUpdate: (cb: (json: string, patches?: readonly unknown[]) => void) => {
        hoisted.remoteListener = cb;
        return () => {
          hoisted.remoteListener = null;
        };
      },
    };
    hoisted.session = {
      snapshotReady: Promise.resolve(),
      bridge,
    };

    render(<BridgeHost />);
    await act(async () => {
      await Promise.resolve();
    });

    const initialScore = {
      mnx: { version: 1 },
      global: { measures: [{}] },
      parts: [
        {
          id: "p1",
          name: "Flute",
          measures: [
            {
              sequences: [
                {
                  content: [
                    {
                      type: "event",
                      id: "e1",
                      duration: { base: 4 },
                      notes: [{ id: "n1", pitch: { step: "C", octave: 4 } }],
                    },
                  ],
                },
              ],
            },
          ],
        },
      ],
    };
    act(() => {
      hoisted.remoteListener?.(JSON.stringify(initialScore));
    });
    expect(loadScore).toHaveBeenLastCalledWith(
      expect.any(Object),
      "shared.mnx",
      JSON.stringify(initialScore),
      false,
      true,
    );
    expect(store.getState().documentGeneration).toBe(1);

    const nextScore = structuredClone(initialScore);
    nextScore.parts[0]!.measures[0]!.sequences[0]!.content[0]!.notes[0]!.pitch = { step: "D", octave: 4 };
    act(() => {
      hoisted.remoteListener?.(JSON.stringify(nextScore));
    });
    expect(applyRemotePatches).toHaveBeenCalledWith([
      expect.objectContaining({
        kind: "setSequenceContent",
        sequencePath: { partId: "p1", measureIndex: 0, voice: 0 },
      }),
    ]);
    expect(loadScore).toHaveBeenCalledTimes(1);
    expect(store.getState().documentGeneration).toBe(1);

    const declinedUpdate = structuredClone(nextScore);
    declinedUpdate.parts[0]!.measures[0]!.sequences[0]!.content[0]!.notes[0]!.pitch = { step: "E", octave: 4 };
    const declinedMnx = JSON.stringify(declinedUpdate);
    bridge.getMnxJson.mockReturnValue(declinedMnx);
    applyRemotePatches.mockReturnValue(false);
    act(() => {
      hoisted.remoteListener?.("", [{ kind: "setSequenceContent" }]);
    });
    expect(loadScore).toHaveBeenLastCalledWith(expect.any(Object), "shared.mnx", declinedMnx, true, true);

    const failedUpdate = structuredClone(declinedUpdate);
    failedUpdate.parts[0]!.measures[0]!.sequences[0]!.content[0]!.notes[0]!.pitch = { step: "F", octave: 4 };
    const failedMnx = JSON.stringify(failedUpdate);
    bridge.getMnxJson.mockReturnValue(failedMnx);
    applyRemotePatches.mockImplementation(() => {
      throw new Error("stale sequence path");
    });
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    act(() => {
      hoisted.remoteListener?.("", [{ kind: "setSequenceContent" }]);
    });
    expect(loadScore).toHaveBeenLastCalledWith(expect.any(Object), "shared.mnx", failedMnx, true, true);
    expect(warn).toHaveBeenCalledWith(
      "[live] Failed to apply remote score patches; falling back to full MNX update:",
      expect.any(Error),
    );
  });
});
