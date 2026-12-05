import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render } from "@testing-library/react";
import { createStore } from "zustand/vanilla";
import type { Score } from "@viritura/core";

const hoisted = vi.hoisted(() => ({
  remoteListener: null as ((mnxJson: string) => void) | null,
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
  hoisted.remoteListener = null;
  hoisted.session = null;
  hoisted.docStore = null;
});

describe("useLiveBridge documentGeneration preservation", () => {
  it("increments documentGeneration on initial remote load, then preserves it on subsequent remote edits", async () => {
    const loadScore = vi.fn(
      (score: Score, _fileName?: string, mnxJson?: string, preserveDocumentGeneration = false) => {
        store.setState((prev) => ({
          score,
          mnxJson: mnxJson ?? prev.mnxJson,
          documentGeneration: prev.documentGeneration + (preserveDocumentGeneration ? 0 : 1),
        }));
      },
    );

    const store = createStore(() => ({
      score: null as Score | null,
      mnxJson: "",
      fileName: "shared.mnx",
      documentGeneration: 0,
      lastCommittedPatches: [] as readonly unknown[],
      loadScore,
    }));

    hoisted.docStore = store;
    hoisted.session = {
      snapshotReady: Promise.resolve(),
      bridge: {
        getMnxJson: () => "",
        getHostClientId: () => 1,
        setMnxJson: vi.fn(),
        applyPatches: vi.fn(),
        onRemoteUpdate: (cb: (json: string) => void) => {
          hoisted.remoteListener = cb;
          return () => {
            hoisted.remoteListener = null;
          };
        },
      },
    };

    render(<BridgeHost />);
    await act(async () => {
      await Promise.resolve();
    });

    // First remote payload into an empty store is a new document load.
    act(() => {
      hoisted.remoteListener?.('{"mnx":{"version":1},"parts":[]}');
    });
    expect(loadScore).toHaveBeenLastCalledWith(
      expect.any(Object),
      "shared.mnx",
      '{"mnx":{"version":1},"parts":[]}',
      false,
    );
    expect(store.getState().documentGeneration).toBe(1);

    // Subsequent remote edits on the already-loaded score preserve documentGeneration
    // so local playback is not stopped and ScoreCanvas is not remounted.
    act(() => {
      hoisted.remoteListener?.('{"mnx":{"version":1},"parts":[{"id":"p1"}]}');
    });
    expect(loadScore).toHaveBeenLastCalledWith(
      expect.any(Object),
      "shared.mnx",
      '{"mnx":{"version":1},"parts":[{"id":"p1"}]}',
      true,
    );
    expect(store.getState().documentGeneration).toBe(1);
  });
});
