import { act, cleanup, renderHook } from "@testing-library/react";
import { createStore } from "zustand/vanilla";
import { useStore } from "zustand";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Score } from "@viritura/core";
import { useAppModeDocument } from "./useAppModeDocument";
import { useScoreViewData } from "./useScoreViewData";
import { useJumpBarDestinations } from "./useJumpBarDestinations";
import { useAppLocalState } from "./useAppLocalState";
import type { WorkspaceModeKind } from "./workspaceMode";

interface DocumentSlice {
  score: Score | null;
  mnxJson: string;
}
const store = createStore<DocumentSlice>(() => ({ score: null, mnxJson: "" }));
vi.mock("../store/DocumentContext", () => ({
  useDocumentStore: (selector: (state: DocumentSlice) => unknown) => useStore(store, selector),
  useDocumentStoreApi: () => store,
}));
vi.mock("../components/SettingsDialog", () => ({ availableCategories: () => [] }));
afterEach(cleanup);

function makeScore(): Score {
  return {
    mnx: { version: 1 },
    global: { measures: [{}] },
    parts: [{ id: "piano", measures: [{ sequences: [] }] }],
    scores: [{ name: "Full score" }],
  };
}

describe("publish subscriptions in the workspace shell", () => {
  it("does not publish unchanged overflow pages back through the workspace shell", () => {
    const { result } = renderHook(useAppLocalState);
    const initial = result.current.printOverflowPages;
    act(() => result.current.handlePrintOverflowChange([]));
    expect(result.current.printOverflowPages).toBe(initial);
    act(() => result.current.handlePrintOverflowChange([1, 3]));
    const overflow = result.current.printOverflowPages;
    act(() => result.current.handlePrintOverflowChange([1, 3]));
    expect(result.current.printOverflowPages).toBe(overflow);
    act(() => result.current.handlePrintOverflowChange([2, 3]));
    expect(result.current.printOverflowPages).toEqual([2, 3]);
    act(() => result.current.handlePrintOverflowChange([]));
    expect(result.current.printOverflowPages).toEqual([]);
  });

  it("ignores local publications in Write and Setup, then reads current data on mode changes", () => {
    const score = makeScore();
    store.setState({ score, mnxJson: "before" });
    let renders = 0;
    const { result, rerender } = renderHook(
      ({ mode }: { mode: WorkspaceModeKind }) => {
        renders++;
        return useAppModeDocument(mode);
      },
      { initialProps: { mode: "write" } },
    );
    const initialRenders = renders;
    const edited = { ...score, parts: [...score.parts] };
    act(() => store.setState({ score: edited, mnxJson: "after" }));
    expect(renders).toBe(initialRenders);
    expect(result.current).toEqual({ documentScore: null, clickMnx: "" });
    rerender({ mode: "setup" });
    const setupRenders = renders;
    act(() => store.setState({ score, mnxJson: "latest" }));
    expect(renders).toBe(setupRenders);
    rerender({ mode: "engrave" });
    expect(result.current.documentScore).toBe(score);
    act(() => store.setState({ score: edited }));
    expect(result.current.documentScore).toBe(edited);
    rerender({ mode: "publish" });
    expect(result.current.documentScore).toBe(edited);
    rerender({ mode: "click" });
    expect(result.current.clickMnx).toBe("latest");
    act(() => store.setState({ mnxJson: "click edit" }));
    expect(result.current.clickMnx).toBe("click edit");
  });

  it("keeps view data and Jump Bar destinations stable on part-content edits but updates score names", () => {
    const score = makeScore();
    store.setState({ score, mnxJson: "before" });
    let renders = 0;
    const selectedPartIds: string[] = [];
    const updateScore = vi.fn();
    const { result } = renderHook(() => {
      renders++;
      return {
        view: useScoreViewData({ updateScore, selectedScoreIndex: 0, selectedPartIds }),
        destinations: useJumpBarDestinations(),
      };
    });
    const entries = result.current.destinations.scoreEntries;
    const initialRenders = renders;
    act(() => store.setState({ score: { ...score, parts: [...score.parts] }, mnxJson: "after" }));
    expect(renders).toBe(initialRenders);
    expect(result.current.destinations.scoreEntries).toBe(entries);
    act(() => store.setState({ score: { ...score, scores: [{ name: "Renamed" }] } }));
    expect(result.current.destinations.scoreEntries[0]!.name).toBe("Renamed");
    expect(result.current.view.resolvedScoreDefs[0]!.name).toBe("Renamed");
    act(() => store.setState({ score: null }));
    expect(result.current.destinations.scoreEntries).toEqual([]);
  });
});
