import { act, renderHook, waitFor } from "@testing-library/react";
import { patch, type Score } from "@viritura/core";
import { getGlobalPerfTracker, type PatchInfo } from "@viritura/renderer";
import { parseMnx, serializeMnx } from "@viritura/format";
import { produce } from "immer";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useMnxChangeReporter } from "../app/useMnxChangeReporter";
import { createDocumentStore } from "../store/documentStore";
import { createHistoryStore } from "../store/historyStore";
import { noteInputActions, resetNoteInputStore } from "../store/noteInputStore";
import { clearBreakInScore, insertBreakInScore } from "../score/ScoreMutations";

function makeScore(step: "C" | "D"): Score {
  return {
    mnx: { version: 1 },
    global: { measures: [{ time: { count: 4, unit: 4 } }] },
    parts: [
      {
        name: "Piano",
        measures: [
          {
            sequences: [
              {
                content: [
                  {
                    type: "event",
                    duration: { base: "whole" },
                    notes: [{ pitch: { step, octave: 4 } }],
                  },
                ],
              },
            ],
          },
        ],
      },
    ],
  };
}

afterEach(() => {
  resetNoteInputStore();
  getGlobalPerfTracker().fastLayoutCallback = null;
});

describe("useMnxChangeReporter", () => {
  it("records cursor positions before and after an edit", async () => {
    const store = createDocumentStore();
    store.getState().loadScore(makeScore("C"));
    const pushState = vi.fn();
    const before = { measureIndex: 0, beatPosition: 0, partIndex: 0, staffIndex: 0 };
    const after = { measureIndex: 0, beatPosition: 1, partIndex: 0, staffIndex: 0 };
    noteInputActions.setCursor(before);
    renderHook(() => useMnxChangeReporter({ store, pushState }));

    act(() => {
      store.getState().updateScore(makeScore("D"));
      noteInputActions.setCursor(after);
    });

    await waitFor(() => {
      expect(pushState).toHaveBeenCalledWith(expect.any(String), "Edit · m. 1", before, after);
    });
  });

  it("uses the previous measure number when recording a removed measure", async () => {
    const score = makeScore("C");
    score.global.measures = [{ number: 0, time: { count: 4, unit: 4 } }, { number: 12 }];
    score.parts[0]!.measures.push({ sequences: [] });
    const store = createDocumentStore();
    store.getState().loadScore(score);
    const pushState = vi.fn();
    renderHook(() => useMnxChangeReporter({ store, pushState }));

    act(() => store.getState().commitPatches([patch.removeMeasures(0, 1)]));

    await waitFor(() => {
      expect(pushState).toHaveBeenCalledWith(expect.any(String), "Remove measures · m. 0", null, null);
    });
  });

  it("resets history when a different document is opened", async () => {
    const store = createDocumentStore();
    const pushState = vi.fn();
    const resetHistory = vi.fn();
    renderHook(() => useMnxChangeReporter({ store, pushState, resetHistory }));

    act(() => store.getState().loadScore(makeScore("C"), "opened.mnx"));

    await waitFor(() => expect(resetHistory).toHaveBeenCalledWith(store.getState().mnxJson));
    expect(pushState).not.toHaveBeenCalled();
  });

  it("does not reset or push history while restoring an undo snapshot", async () => {
    const store = createDocumentStore();
    store.getState().loadScore(makeScore("C"), "opened.mnx");
    const generation = store.getState().documentGeneration;
    const pushState = vi.fn();
    const resetHistory = vi.fn();
    renderHook(() => useMnxChangeReporter({ store, pushState, resetHistory }));

    act(() => store.getState().loadScore(makeScore("D"), undefined, undefined, true));

    await waitFor(() => expect(store.getState().mnxJson).toContain('"step":"D"'));
    expect(store.getState().documentGeneration).toBe(generation);
    expect(resetHistory).not.toHaveBeenCalled();
    expect(pushState).not.toHaveBeenCalled();
  });

  it.each(["incremental", "full load"] as const)(
    "does not add a remote %s update to history when local edits are unsaved",
    async (kind) => {
      const store = createDocumentStore();
      store.getState().loadScore(makeScore("C"), "shared.mnx");
      const pushState = vi.fn();
      const syncCurrentMnxJson = vi.fn();
      const onMnxChange = vi.fn();
      renderHook(() => useMnxChangeReporter({ store, pushState, syncCurrentMnxJson, onMnxChange }));

      await act(async () => {
        store.getState().updateScore(makeScore("D"));
        await Promise.resolve();
      });
      expect(pushState).toHaveBeenCalledTimes(1);
      expect(store.getState().dirty).toBe(true);
      pushState.mockClear();

      await act(async () => {
        if (kind === "incremental") {
          store.getState().updateScore(makeScore("C"), undefined, undefined, { remote: true });
        } else {
          store.getState().loadScore(makeScore("C"), "shared.mnx", undefined, true, true);
        }
        await Promise.resolve();
      });

      expect(store.getState().dirty).toBe(true);
      expect(pushState).not.toHaveBeenCalled();
      expect(syncCurrentMnxJson).toHaveBeenLastCalledWith(store.getState().mnxJson);
      expect(onMnxChange).toHaveBeenLastCalledWith(store.getState().mnxJson);
    },
  );

  it("patches only the changed measures when undo restores a snapshot", async () => {
    const base = makeScore("C");
    base.global.measures.push({});
    base.parts[0]!.measures.push(structuredClone(base.parts[0]!.measures[0]!));
    const store = createDocumentStore();
    // Real documents carry parser-minted IDs, so snapshots round-trip stably.
    store.getState().loadScore(parseMnx(JSON.parse(JSON.stringify(serializeMnx(base)))));
    const loaded = store.getState().workingScore!;
    const history = createHistoryStore(store.getState().mnxJson, {
      current: (mnxJson) => {
        store.getState().loadScore(parseMnx(JSON.parse(mnxJson)), undefined, mnxJson, true);
      },
    });
    renderHook(() => useMnxChangeReporter({ store, pushState: history.getState().pushState }));
    const dispatched: Array<PatchInfo | undefined> = [];
    getGlobalPerfTracker().fastLayoutCallback = (_json, patchInfo) => {
      dispatched.push(patchInfo);
    };

    const edited = produce(loaded, (draft) => {
      const event = draft.parts[0]!.measures[1]!.sequences[0]!.content[0];
      if (event?.type === "event") event.notes![0]!.pitch.step = "D";
    });
    act(() => store.getState().updateScore(edited));
    await waitFor(() => expect(history.getState().canUndo).toBe(true));
    dispatched.length = 0;

    act(() => {
      history.getState().undo();
    });

    expect(dispatched).toHaveLength(1);
    expect(dispatched[0]?.structuralChange).toBe(false);
    expect(dispatched[0]?.changedGlobalMeasures).toEqual([]);
    expect([...(dispatched[0]?.changedPartMeasures ?? [])]).toEqual([[0, [1]]]);
    expect(dispatched[0]?.prebuiltPatchJson).toContain('"step":"C"');
  });

  it("keeps the full restore layout when undo arrives while a layout is in flight", async () => {
    const store = createDocumentStore();
    store.getState().loadScore(makeScore("C"));
    const dispatched: Array<PatchInfo | undefined> = [];
    getGlobalPerfTracker().fastLayoutCallback = (_json, patchInfo) => {
      dispatched.push(patchInfo);
      return new Promise<void>(() => {});
    };

    act(() => store.getState().updateScore(makeScore("D")));
    act(() => store.getState().loadScore(makeScore("C"), undefined, undefined, true));

    expect(dispatched).toHaveLength(2);
    expect(dispatched[1]).toBeUndefined();
  });

  it("undoes a structural break before its asynchronous layout completes", async () => {
    const base = makeScore("C");
    base.global.measures = [{ id: "m1", time: { count: 4, unit: 4 } }, { id: "m2" }];
    base.parts[0]!.measures.push({ sequences: [] });
    base.scores = [{ name: "Piano" }];
    const store = createDocumentStore();
    store.getState().loadScore(base);
    const history = createHistoryStore(store.getState().mnxJson, {
      current: (mnxJson) => {
        store.getState().loadScore(parseMnx(JSON.parse(mnxJson)), undefined, mnxJson, true);
      },
    });
    renderHook(() => useMnxChangeReporter({ store, pushState: history.getState().pushState }));

    let finishLayout: (() => void) | undefined;
    getGlobalPerfTracker().fastLayoutCallback = () =>
      new Promise<void>((resolve) => {
        finishLayout = resolve;
      });

    act(() => {
      store.getState().updateScore(insertBreakInScore(base, 0, "m2", "system"));
    });

    await waitFor(() => expect(history.getState().canUndo).toBe(true));
    expect(finishLayout).toBeDefined();

    act(() => {
      history.getState().undo();
    });
    expect(store.getState().workingScore?.scores?.[0]?.layoutBreaks).toBeUndefined();

    await act(async () => {
      finishLayout?.();
      await Promise.resolve();
    });
    expect(store.getState().workingScore?.scores?.[0]?.layoutBreaks).toBeUndefined();
  });

  it("restores a deleted page break before its asynchronous layout completes", async () => {
    const base = makeScore("C");
    base.global.measures = [{ id: "m1", time: { count: 4, unit: 4 } }, { id: "m2" }];
    base.parts[0]!.measures.push({ sequences: [] });
    base.scores = [{ name: "Piano", layoutBreaks: [{ measure: "m2", kind: "page" }] }];
    const store = createDocumentStore();
    store.getState().loadScore(base);
    const history = createHistoryStore(store.getState().mnxJson, {
      current: (mnxJson) => {
        store.getState().loadScore(parseMnx(JSON.parse(mnxJson)), undefined, mnxJson, true);
      },
    });
    renderHook(() => useMnxChangeReporter({ store, pushState: history.getState().pushState }));

    let finishLayout: (() => void) | undefined;
    getGlobalPerfTracker().fastLayoutCallback = () =>
      new Promise<void>((resolve) => {
        finishLayout = resolve;
      });

    act(() => {
      store.getState().updateScore(clearBreakInScore(base, 0, "m2"));
    });

    await waitFor(() => expect(history.getState().historySize).toBe(2));
    expect(store.getState().workingScore?.scores?.[0]?.layoutBreaks).toBeUndefined();

    act(() => {
      history.getState().undo();
    });
    expect(store.getState().workingScore?.scores?.[0]?.layoutBreaks).toEqual([{ measure: "m2", kind: "page" }]);

    await act(async () => {
      finishLayout?.();
      await Promise.resolve();
    });
    expect(store.getState().workingScore?.scores?.[0]?.layoutBreaks).toEqual([{ measure: "m2", kind: "page" }]);
  });
});
