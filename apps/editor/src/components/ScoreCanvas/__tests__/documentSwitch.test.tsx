import { act, cleanup, render, waitFor } from "@testing-library/react";
import { useEffect } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { Score } from "@viritura/core";
import type { DisplayList, ScoreInfo } from "@viritura/renderer";
import { DocumentProvider, useDocumentStoreApi } from "../../../store/DocumentContext";
import type { DocumentStore } from "../../../store/documentStore";
import { useSelectionStore } from "../../../store/selectionStore";
import { ScoreCanvas } from "../ScoreCanvas";
import { computeDisplayListImpl } from "../computeDisplayList";
import type { initWasmAndFont } from "../initWasmAndFont";

const { getScoreInfo, viewportSizes } = vi.hoisted(() => ({
  getScoreInfo: vi.fn(),
  viewportSizes: [] as { contentWidth: number; contentHeight: number }[],
}));

vi.mock("../initWasmAndFont", () => ({
  initWasmAndFont: (args: Parameters<typeof initWasmAndFont>[0]) => {
    args.backendRef.current = {
      hasRetainedScore: () => false,
      getScoreInfo,
    } as unknown as NonNullable<typeof args.backendRef.current>;
    args.setWasmReady(true);
    return () => {};
  },
}));
vi.mock("../computeDisplayList", () => ({
  computeDisplayListImpl: vi.fn(),
  prewarmPatchChain: async () => {},
  // No retained score: view switches take the full layout path.
  tryRelayoutScoreView: async () => null,
}));
vi.mock("../paintScoreFrame", () => ({ paintScoreFrame: vi.fn() }));
vi.mock("../../InputCursor", () => ({ InputCursor: () => null }));
vi.mock("../../../hooks/useViewport", async () => {
  const { useRef } = await import("react");
  return {
    useViewport: (args: { contentWidth: number; contentHeight: number }) => {
      viewportSizes.push({ contentWidth: args.contentWidth, contentHeight: args.contentHeight });
      return {
        viewport: { zoom: 1, scrollX: 0, scrollY: 0 },
        containerRef: useRef(null),
        dragLockRef: useRef(false),
        isDragging: false,
        resetViewport: vi.fn(),
        setZoom: vi.fn(),
        setScroll: vi.fn(),
      };
    },
  };
});

function partScore(partIds: string[], scoreViewNames: string[] = []): Score {
  const score: Score = {
    mnx: { version: 1 },
    global: { measures: [{}] },
    parts: partIds.map((id) => ({ id, name: id, measures: [{ sequences: [{ content: [] }] }] })),
  };
  if (scoreViewNames.length > 0) {
    score.layouts = [{ id: "full", content: partIds.map((part) => ({ type: "staff", sources: [{ part }] })) }];
    score.scores = scoreViewNames.map((name) => ({ name, layout: "full" }));
  }
  return score;
}

/** One staff row per laid-out part, so content size identifies the document. */
function frameFor(info: ScoreInfo): DisplayList {
  return { width: 800, height: 100 * info.partCount, commands: [], elementIds: [], elementBboxes: [] };
}

let store: DocumentStore;
function StoreBridge() {
  const documentStore = useDocumentStoreApi();
  useEffect(() => {
    store = documentStore;
  }, [documentStore]);
  return null;
}

function layoutCalls() {
  return vi.mocked(computeDisplayListImpl).mock.calls.map(([args]) => args);
}

function lastLayout() {
  return layoutCalls().at(-1);
}

function mount() {
  const onScoreInfoChange = vi.fn();
  const onLayoutsChange = vi.fn();
  const ui = (viewMode: "page" | "horizon") => (
    <DocumentProvider>
      <StoreBridge />
      <ScoreCanvas
        viewMode={viewMode}
        initialZoom={1}
        onScoreInfoChange={onScoreInfoChange}
        onLayoutsChange={onLayoutsChange}
      />
    </DocumentProvider>
  );
  const view = render(ui("page"));
  return { ...view, ui, onScoreInfoChange, onLayoutsChange };
}

beforeEach(() => {
  vi.clearAllMocks();
  viewportSizes.length = 0;
  useSelectionStore.setState(useSelectionStore.getInitialState());
  vi.mocked(computeDisplayListImpl).mockImplementation(async (args) => frameFor(args.info));
});
afterEach(() => {
  cleanup();
  useSelectionStore.setState(useSelectionStore.getInitialState());
});

it("lays out a second opened document with its own metadata and view state", async () => {
  const { onScoreInfoChange, onLayoutsChange } = mount();

  act(() => store.getState().loadScore(partScore(["solo"]), "solo.mnx"));
  await waitFor(() => expect(lastLayout()?.info).toMatchObject({ partCount: 1, scoreCount: 0 }));
  await waitFor(() => expect(viewportSizes.at(-1)).toMatchObject({ contentHeight: 100 }));

  act(() =>
    useSelectionStore.getState()._dispatch({ type: "SELECT_MEASURE", partIndex: 0, staffIndex: 0, measureIndex: 0 }),
  );
  expect(useSelectionStore.getState().selection).not.toBeNull();
  vi.mocked(computeDisplayListImpl).mockClear();

  act(() => store.getState().loadScore(partScore(["flute", "oboe", "clarinet"], ["Full score", "Winds"]), "trio.mnx"));
  await waitFor(() =>
    expect(lastLayout()?.info).toEqual({
      partCount: 3,
      partNames: ["flute", "oboe", "clarinet"],
      partIds: ["flute", "oboe", "clarinet"],
      measureCount: 1,
      layoutCount: 1,
      scoreCount: 2,
      scoreNames: ["Full score", "Winds"],
    }),
  );
  await waitFor(() => expect(onLayoutsChange).toHaveBeenLastCalledWith(["Full score", "Winds"]));
  await waitFor(() => expect(viewportSizes.at(-1)).toMatchObject({ contentHeight: 300 }));
  expect(onScoreInfoChange).toHaveBeenLastCalledWith(expect.stringContaining("flute, oboe, clarinet"));
  expect(useSelectionStore.getState().selection).toEqual(useSelectionStore.getInitialState().selection);
  // The seeded relayout keys belong to the new document: one layout, no
  // follow-up score-view or width relayout of the same content.
  await new Promise((resolve) => setTimeout(resolve, 50));
  expect(layoutCalls()).toHaveLength(1);
  // The parsed document model supplies the metadata; the worker never re-parses it.
  expect(getScoreInfo).not.toHaveBeenCalled();
});

it("routes a view switch after a second open with the new document's metadata", async () => {
  const { rerender, ui } = mount();
  act(() => store.getState().loadScore(partScore(["solo"]), "solo.mnx"));
  await waitFor(() => expect(lastLayout()?.info.partCount).toBe(1));
  act(() => store.getState().loadScore(partScore(["flute", "oboe"], ["Full score"]), "duo.mnx"));
  await waitFor(() => expect(lastLayout()?.info.partCount).toBe(2));

  vi.mocked(computeDisplayListImpl).mockClear();
  rerender(ui("horizon"));
  await waitFor(() => expect(lastLayout()?.viewMode).toBe("horizon"));
  expect(lastLayout()?.info).toMatchObject({ partCount: 2, scoreCount: 1 });
});

it("routes a non-patchable undo restore that changes the part count from the restored score", async () => {
  mount();
  act(() => store.getState().loadScore(partScore(["flute", "oboe", "clarinet"]), "trio.mnx"));
  await waitFor(() => expect(lastLayout()?.info.partCount).toBe(3));
  vi.mocked(computeDisplayListImpl).mockClear();

  act(() => store.getState().loadScore(partScore(["flute", "oboe"]), undefined, undefined, true));
  await waitFor(() => expect(lastLayout()?.info).toMatchObject({ partCount: 2, partIds: ["flute", "oboe"] }));
  expect(getScoreInfo).not.toHaveBeenCalled();
});
