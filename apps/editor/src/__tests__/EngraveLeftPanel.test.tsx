import { useEffect, type ReactNode } from "react";
import { act, cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { resolveScorePageSetup, type Score } from "@viritura/core";
import { parseMnx, serializeMnx } from "@viritura/format";
import { TooltipPrimitives } from "@viritura/ui";
import { EngraveLeftPanel } from "../components/modes/engrave/EngraveLeftPanel";
import { PageSetupDialog } from "../components/PageSetupDialog";
import { DocumentProvider, useDocumentStore } from "../store/DocumentContext";
import { resetSelectionStore, useSelectionStore } from "../store/selectionStore";
import { getGlobalPerfTracker } from "@viritura/renderer";
import { useDocumentStoreApi } from "../store/DocumentContext";
import type { DocumentStore } from "../store/documentStore";
import { AutoHideEmptyStavesControl } from "../components/modes/engrave/EngraveLeftPanel/AutoHideEmptyStavesControl";
import { useAutoHideEmptyParts, useEngraveContextRefs } from "../components/modes/engrave/hooks";
import { useStyleEditorStore } from "../components/modes/engrave/StyleEditor";
import { layoutOverrides } from "../engraveStyle";

afterEach(() => {
  getGlobalPerfTracker().fastLayoutCallback = null;
  cleanup();
  resetSelectionStore();
  useStyleEditorStore.getState().openLayout();
});

const SCORE: Score = {
  mnx: { version: 1 },
  global: { measures: [{ id: "m1", time: { count: 4, unit: 4 } }] },
  parts: [
    { id: "p1", name: "Flute", measures: [{ sequences: [{ content: [] }] }] },
    { id: "p2", name: "Oboe", measures: [{ sequences: [{ content: [] }] }] },
  ],
  layouts: [
    {
      id: "full",
      content: [
        { type: "staff", sources: [{ part: "p1", labelRef: { ref: "auto" } }] },
        { type: "staff", sources: [{ part: "p2", labelRef: { ref: "auto" } }] },
      ],
    },
    { id: "wind.flutes.flute", content: [{ type: "staff", sources: [{ part: "p1", labelRef: { ref: "auto" } }] }] },
  ],
  scores: [
    {
      name: "Full Score",
      layout: "full",
      pageSetup: { width: 297, height: 420, spatiumMm: 1.25 },
      textFrames: [
        {
          id: "title",
          content: [{ text: "Program note" }],
          locator: { type: "page", pageIndex: 0 },
          placement: { anchor: "top-left", offset: { x: 0, y: 0 } },
          width: { unit: "staffSpaces", value: 20 },
        },
      ],
    },
    { name: "Flute", layout: "wind.flutes.flute" },
  ],
};

function WithScore({ children, score = SCORE }: { readonly children: ReactNode; readonly score?: Score }) {
  const loadScore = useDocumentStore((state) => state.loadScore);
  const loaded = useDocumentStore((state) => state.score !== null);
  useEffect(() => loadScore(score, "engrave-tabs-test.mnx"), [loadScore, score]);
  return loaded ? children : null;
}

function LiveAutoHideControl({ scoreIndex, onStore }: { scoreIndex: number; onStore: (store: DocumentStore) => void }) {
  const store = useDocumentStoreApi();
  const score = useDocumentStore((state) => state.score);
  const updateScore = useDocumentStore((state) => state.updateScore);
  const refs = useEngraveContextRefs(score, scoreIndex, updateScore);
  const onChange = useAutoHideEmptyParts(refs);
  useEffect(() => onStore(store), [onStore, store]);
  return score ? <AutoHideEmptyStavesControl score={score} scoreIndex={scoreIndex} onChange={onChange} /> : null;
}

function LivePanel({ onStore }: { onStore: (store: DocumentStore) => void }) {
  const store = useDocumentStoreApi();
  const score = useDocumentStore((state) => state.workingScore ?? state.score);
  useEffect(() => onStore(store), [onStore, store]);
  return (
    <EngraveLeftPanel
      score={score}
      activeScoreIndex={0}
      onInstrumentNameDisplayChange={vi.fn()}
      onAutoHideEmptyPartsChange={vi.fn()}
      selectedBreakKind={null}
      hasLayoutOverrides={false}
      onRemoveSelectedBreak={vi.fn()}
      onResetAll={vi.fn()}
    />
  );
}

function renderLivePanel(score: Score = SCORE) {
  const handle: { store?: DocumentStore } = {};
  render(
    <TooltipPrimitives.Provider delayDuration={0}>
      <DocumentProvider>
        <WithScore score={score}>
          <LivePanel
            onStore={(value) => {
              handle.store = value;
            }}
          />
        </WithScore>
      </DocumentProvider>
    </TooltipPrimitives.Provider>,
  );
  return handle;
}

function renderPanel(onInstrumentNameDisplayChange = vi.fn()) {
  const onRemoveSelectedBreak = vi.fn();
  const onResetAll = vi.fn();
  const onAutoHideEmptyPartsChange = vi.fn();
  return {
    ...render(
      <TooltipPrimitives.Provider delayDuration={0}>
        <DocumentProvider>
          <WithScore>
            <EngraveLeftPanel
              score={SCORE}
              activeScoreIndex={0}
              onInstrumentNameDisplayChange={onInstrumentNameDisplayChange}
              onAutoHideEmptyPartsChange={onAutoHideEmptyPartsChange}
              selectedBreakKind="page"
              selectedAfterMeasureNumber={12}
              hasLayoutOverrides
              onRemoveSelectedBreak={onRemoveSelectedBreak}
              onResetAll={onResetAll}
            />
          </WithScore>
        </DocumentProvider>
      </TooltipPrimitives.Provider>,
    ),
    onInstrumentNameDisplayChange,
    onAutoHideEmptyPartsChange,
    onRemoveSelectedBreak,
    onResetAll,
  };
}

describe("EngraveLeftPanel", () => {
  it("chooses score and part profiles together while preserving layout overrides", async () => {
    const user = userEvent.setup();
    const score = structuredClone(SCORE);
    score.layoutProfiles = [
      { id: "default-part", name: "Study", role: "score", pageSetup: { margins: { top: 21 } } },
      { id: "large-print", name: "Large print", role: "part", pageSetup: { margins: { top: 42 } } },
    ];
    score.scores![0]!.pageSetup = {
      ...score.scores![0]!.pageSetup,
      pageTurns: { enabled: true, comfortableSecs: 9 },
    };
    score.scores![0]!.barNumbers = { frequency: "everyBar" };
    const handle = renderLivePanel(score);
    const picker = await screen.findByRole("combobox", { name: "Layout profile" });
    const original = structuredClone(handle.store!.getState().workingScore!.scores!);
    expect(screen.queryByRole("combobox", { name: "Layout type" })).toBeNull();
    expect(picker.textContent).toContain("Score");

    await user.click(picker);
    await user.click(await screen.findByRole("option", { name: "Study (scores)" }));
    let updated = handle.store!.getState().workingScore!;
    expect(updated.scores![0]!.layoutProfile).toBe("default-part");
    expect(updated.scores![0]!.pageSetupRole).toBeUndefined();
    expect(resolveScorePageSetup(updated, 0).margins.top).toBe(21);

    await user.click(picker);
    await user.click(await screen.findByRole("option", { name: "Large print (parts)" }));
    updated = handle.store!.getState().workingScore!;
    expect(updated.scores![0]).toMatchObject({ pageSetupRole: "part", layoutProfile: "large-print" });
    expect(updated.scores![0]!.pageSetup).toEqual(original[0]!.pageSetup);
    expect(updated.scores![0]!.barNumbers).toEqual(original[0]!.barNumbers);
    expect(updated.scores![0]!.textFrames).toEqual(original[0]!.textFrames);
    expect(updated.scores![1]).toEqual(original[1]);
    expect(resolveScorePageSetup(updated, 0).margins.top).toBe(42);
    const reopened = parseMnx(JSON.parse(handle.store!.getState().mnxJson));
    expect(reopened.scores![0]).toMatchObject({
      pageSetupRole: "part",
      layoutProfile: "large-print",
      pageSetup: original[0]!.pageSetup,
      barNumbers: original[0]!.barNumbers,
    });
    expect(resolveScorePageSetup(reopened, 0).margins.top).toBe(42);

    await user.click(picker);
    await user.click(await screen.findByRole("option", { name: "Part", exact: true }));
    updated = handle.store!.getState().workingScore!;
    expect(updated.scores![0]!.pageSetupRole).toBe("part");
    expect(updated.scores![0]!.layoutProfile).toBeUndefined();

    await user.click(picker);
    await user.click(await screen.findByRole("option", { name: "Score", exact: true }));
    updated = handle.store!.getState().workingScore!;
    expect(updated.scores![0]!.pageSetupRole).toBe("score");
    expect(updated.scores![0]!.layoutProfile).toBeUndefined();
    expect(updated.scores![0]!.pageSetup).toEqual(original[0]!.pageSetup);
  });

  it("starts layout categories collapsed and opens them independently", async () => {
    const user = userEvent.setup();
    renderPanel();
    const panelElement = await screen.findByTestId("layout-style-panel");
    const panel = within(panelElement);
    const categories = ["Bar numbers", "Instrument Labels", "Page layout", "Page turns", "Systems and breaks"];
    expect(
      panel
        .getAllByRole("button", { expanded: false })
        .filter((button) => !button.hasAttribute("aria-haspopup"))
        .map((button) => button.textContent?.trim()),
    ).toEqual(categories);

    for (const name of categories) {
      expect(panel.getByRole("button", { name, exact: true }).getAttribute("aria-expanded")).toBe("false");
    }
    expect(panel.queryByRole("combobox", { name: "Page size" })).toBeNull();
    expect(panel.queryByText("Page break after measure 12.")).toBeNull();

    await user.click(panel.getByRole("button", { name: "Page layout", exact: true }));
    expect(panel.getByRole("combobox", { name: "Page size" })).toBeTruthy();
    await user.click(panel.getByRole("button", { name: "Systems and breaks" }));
    expect(panel.getByText("Page break after measure 12.")).toBeTruthy();
    await user.click(panel.getByRole("button", { name: "Page layout", exact: true }));
    expect(panel.getByRole("button", { name: "Page layout", exact: true }).getAttribute("aria-expanded")).toBe("false");
    expect(panel.getByRole("button", { name: "Systems and breaks" }).getAttribute("aria-expanded")).toBe("true");
  });

  it("stores a sparse layout override and resets it to the inherited value", async () => {
    const user = userEvent.setup();
    const handle = renderLivePanel();
    await user.click(await screen.findByRole("button", { name: "Page layout", exact: true }));
    await user.click(await screen.findByRole("combobox", { name: "Staff size" }));
    await user.click(await screen.findByRole("option", { name: "Rastral 0 — 8.0mm" }));
    expect(handle.store?.getState().workingScore?.scores?.[0]?.pageSetup).toEqual({
      width: 297,
      height: 420,
      spatiumMm: 2,
    });

    await user.click(screen.getByRole("button", { name: "Staff size actions" }));
    await user.click(await screen.findByRole("menuitem", { name: /^Reset to Rastral/ }));
    expect(handle.store?.getState().workingScore?.scores?.[0]?.pageSetup).toEqual({ width: 297, height: 420 });
    expect(handle.store?.getState().workingScore?.scores?.[0]?.textFrames).toEqual(SCORE.scores?.[0]?.textFrames);
  });

  it("edits custom page dimensions and precise staff size", async () => {
    const user = userEvent.setup();
    const handle = renderLivePanel();
    await user.click(await screen.findByRole("button", { name: "Page layout", exact: true }));
    await user.click(screen.getByRole("combobox", { name: "Page size" }));
    await user.click(screen.getByRole("option", { name: "Custom" }));
    const width = screen.getByRole("textbox", { name: "Width" });
    await user.clear(width);
    await user.type(width, "250");
    await user.tab();
    expect(handle.store?.getState().workingScore?.scores?.[0]?.pageSetup?.width).toBe(250);

    const spatium = screen.getByRole("spinbutton", { name: "Spatium (mm)" });
    await user.clear(spatium);
    await user.type(spatium, "1.337");
    await user.tab();
    expect(handle.store?.getState().workingScore?.scores?.[0]?.pageSetup?.spatiumMm).toBe(1.337);
    expect(screen.getByRole("combobox", { name: "Staff size" }).textContent).toContain("Custom");
  });

  it("edits the house style without showing layout pills and keeps overrides reviewable", async () => {
    const user = userEvent.setup();
    const handle = renderLivePanel();
    await user.click(await screen.findByRole("tab", { name: "House style" }));
    expect(screen.getByTestId("house-style-mode")).toBeTruthy();
    expect(screen.getByRole("tab", { name: "Layout" })).toBeTruthy();

    await user.click(screen.getByRole("button", { name: "Page Layout", exact: true }));
    await user.click(screen.getByRole("combobox", { name: "Staff size" }));
    await user.click(await screen.findByRole("option", { name: "Rastral 0 — 8.0mm" }));
    expect(handle.store?.getState().workingScore?.pageSetupDefaults?.score).toEqual({ spatiumMm: 2 });
    expect(handle.store?.getState().workingScore?.scores?.[0]?.pageSetup?.spatiumMm).toBe(1.25);

    expect(screen.queryByText("Custom in")).toBeNull();
    expect(screen.queryByRole("button", { name: "Full Score custom setting" })).toBeNull();
    await user.click(screen.getByRole("button", { name: "Staff size actions" }));
    expect(screen.getByRole("menuitem", { name: "Clear 1 custom layout setting" })).toBeTruthy();
    await user.keyboard("{Escape}");
    await user.click(screen.getByRole("tab", { name: "Layout" }));
    await user.click(screen.getByRole("button", { name: "Review" }));
    const review = screen.getByRole("dialog", { name: "Custom layout settings" });
    expect(within(review).getByText("Full Score")).toBeTruthy();
    expect(within(review).getByText(/Staff size/)).toBeTruthy();
    const fullScoreSettings = within(review).getByText("Full Score").closest("section")!;
    await user.click(within(fullScoreSettings).getByRole("button", { name: "Open" }));
    expect(useStyleEditorStore.getState().tab).toBe("layout");
    expect(await screen.findByTestId("layout-style-panel")).toBeTruthy();
  });

  it("only shows house style actions for named profiles", async () => {
    const user = userEvent.setup();
    renderLivePanel();
    await user.click(await screen.findByRole("tab", { name: "House style" }));
    expect(screen.getByRole("button", { name: "Presets" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "More house style actions" })).toBeNull();

    await user.click(screen.getByRole("combobox", { name: "Editing profile" }));
    await user.click(await screen.findByRole("option", { name: "Part", exact: true }));
    expect(screen.queryByRole("button", { name: "More house style actions" })).toBeNull();

    await user.click(screen.getByRole("combobox", { name: "Editing profile" }));
    await user.click(await screen.findByRole("option", { name: "New profile" }));
    await user.type(await screen.findByRole("textbox", { name: "Name" }), "Large print");
    await user.click(screen.getByRole("button", { name: "Create profile" }));
    await user.click(await screen.findByRole("button", { name: "More house style actions" }));
    expect(screen.getByRole("menuitem", { name: "Rename Large print profile" })).toBeTruthy();
    expect(screen.getByRole("menuitem", { name: "Delete Large print profile" })).toBeTruthy();

    await user.keyboard("{Escape}");
    await user.click(screen.getByRole("combobox", { name: "Editing profile" }));
    await user.click(await screen.findByRole("option", { name: "Score", exact: true }));
    expect(screen.queryByRole("button", { name: "More house style actions" })).toBeNull();
  });

  it("updates and coalesces rapid checkbox toggles before a pending layout finishes", async () => {
    const user = userEvent.setup();
    let store: DocumentStore | undefined;
    const onStore = (value: DocumentStore) => {
      store = value;
    };
    render(
      <DocumentProvider>
        <WithScore>
          <LiveAutoHideControl scoreIndex={0} onStore={onStore} />
        </WithScore>
      </DocumentProvider>,
    );
    const oboe = await screen.findByRole("checkbox", { name: "Auto-hide empty staves: Oboe" });
    const flute = screen.getByRole("checkbox", { name: "Auto-hide empty staves: Flute" });
    const layouts: string[] = [];
    const completions: Array<() => void> = [];
    const layout = vi.fn((json: string) => {
      layouts.push(json);
      return new Promise<void>((resolve) => completions.push(resolve));
    });
    getGlobalPerfTracker().fastLayoutCallback = layout;
    const paintedScore = store?.getState().score;

    await user.click(oboe);
    await user.click(flute);
    await user.click(oboe);
    expect((oboe as HTMLInputElement).checked).toBe(false);
    expect((flute as HTMLInputElement).checked).toBe(true);
    expect(store?.getState().workingScore?.scores?.[0]?.autoHideEmptyParts).toEqual(["p1"]);
    expect(store?.getState().score).toBe(paintedScore);
    expect(layout).toHaveBeenCalledTimes(1);

    await act(async () => completions.shift()?.());
    expect(layout).toHaveBeenCalledTimes(2);
    expect(JSON.parse(layouts[1]!).scores[0]._x.viritura.autoHideEmptyParts).toEqual(["p1"]);
    await act(async () => completions.shift()?.());
    // The edited score publishes after the frame carrying its ink is presented.
    await waitFor(() => expect(store?.getState().score?.scores?.[0]?.autoHideEmptyParts).toEqual(["p1"]));
    expect(store?.getState().score?.scores?.[1]?.autoHideEmptyParts).toBeUndefined();
  });

  it("keeps selections scoped to the active score while layout is pending", async () => {
    const user = userEvent.setup();
    let store: DocumentStore | undefined;
    const onStore = (value: DocumentStore) => {
      store = value;
    };
    const panel = (scoreIndex: number) => (
      <DocumentProvider>
        <WithScore>
          <LiveAutoHideControl scoreIndex={scoreIndex} onStore={onStore} />
        </WithScore>
      </DocumentProvider>
    );
    const { rerender } = render(panel(0));
    const oboe = await screen.findByRole("checkbox", { name: "Auto-hide empty staves: Oboe" });
    const completions: Array<() => void> = [];
    getGlobalPerfTracker().fastLayoutCallback = () => new Promise<void>((resolve) => completions.push(resolve));
    await user.click(oboe);
    rerender(panel(1));
    const flute = screen.getByRole("checkbox", { name: "Auto-hide empty staves: Flute" });
    expect((flute as HTMLInputElement).checked).toBe(false);
    await user.click(flute);
    expect(store?.getState().workingScore?.scores?.[0]?.autoHideEmptyParts).toEqual(["p2"]);
    expect(store?.getState().workingScore?.scores?.[1]?.autoHideEmptyParts).toEqual(["p1"]);
    rerender(panel(0));
    expect((screen.getByRole("checkbox", { name: "Auto-hide empty staves: Oboe" }) as HTMLInputElement).checked).toBe(
      true,
    );
    await act(async () => completions.shift()?.());
    await act(async () => completions.shift()?.());
  });

  it("lets the active score opt individual instruments into empty-staff hiding", async () => {
    const user = userEvent.setup();
    const { onAutoHideEmptyPartsChange } = renderPanel();
    await user.click(await screen.findByRole("tab", { name: "Layout" }));
    await user.click(screen.getByRole("button", { name: "Systems and breaks" }));
    await user.click(screen.getByRole("checkbox", { name: "Auto-hide empty staves: Oboe" }));
    expect(onAutoHideEmptyPartsChange).toHaveBeenCalledWith({ kind: "parts", partIds: ["p2"] });
    expect((screen.getByRole("checkbox", { name: "Auto-hide empty staves: Flute" }) as HTMLInputElement).checked).toBe(
      false,
    );
  });

  it.each([0, 1])("does not offer bulk auto-hide actions with multiple same-role views (view %i)", (scoreIndex) => {
    const score: Score = {
      ...SCORE,
      scores: [...SCORE.scores!, { ...SCORE.scores![scoreIndex]!, name: "Another view" }],
    };
    render(
      <DocumentProvider>
        <AutoHideEmptyStavesControl score={score} scoreIndex={scoreIndex} onChange={vi.fn()} />
      </DocumentProvider>,
    );
    expect(screen.getByRole("checkbox", { name: "Show all staves on the first system" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Apply to all/ })).toBeNull();
  });

  it("states the view scope and stores the first-system choice on the active view", async () => {
    const user = userEvent.setup();
    let store: DocumentStore | undefined;
    render(
      <DocumentProvider>
        <WithScore>
          <LiveAutoHideControl
            scoreIndex={0}
            onStore={(value) => {
              store = value;
            }}
          />
        </WithScore>
      </DocumentProvider>,
    );
    expect(await screen.findByText(/Applies to this score view only/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Apply to all/ })).toBeNull();
    await user.click(screen.getByRole("checkbox", { name: "Show all staves on the first system" }));
    expect(store?.getState().workingScore?.scores?.[0]?.autoHideEmptyStaves).toEqual({ firstSystem: "show" });
    expect(store?.getState().workingScore?.scores?.[1]?.autoHideEmptyStaves).toBeUndefined();
  });

  it("opens existing frame properties on canvas selection without a Text tab or creation actions", async () => {
    renderPanel();
    await screen.findByRole("tab", { name: "Selection" });
    expect(screen.queryByRole("tab", { name: "Text" })).toBeNull();
    act(() => {
      useSelectionStore.setState({ selection: { kind: "single", elementId: "text-frame/title" } });
    });
    expect(screen.getByRole("tab", { name: "Selection" }).getAttribute("aria-selected")).toBe("true");
    expect((await screen.findByRole("textbox", { name: "Text", exact: true })).textContent).toBe("Program note");
    expect(screen.queryByRole("button", { name: /Add .*frame/ })).toBeNull();
  });
  it("honors an explicit request for Layout with a selection and still follows later selections", async () => {
    renderPanel();
    await screen.findByRole("tab", { name: "Layout" });
    act(() => useSelectionStore.setState({ selection: { kind: "single", elementId: "text-frame/title" } }));
    expect(screen.getByRole("tab", { name: "Selection" }).getAttribute("aria-selected")).toBe("true");
    act(() => useStyleEditorStore.getState().openLayout());
    expect(screen.getByRole("tab", { name: "Layout" }).getAttribute("aria-selected")).toBe("true");
    act(() => useSelectionStore.setState({ selection: { kind: "single", elementId: "another" } }));
    expect(screen.getByRole("tab", { name: "Selection" }).getAttribute("aria-selected")).toBe("true");
  });
  it("stays on House style when a frame is selected on the canvas", async () => {
    const user = userEvent.setup();
    renderLivePanel();
    await user.click(await screen.findByRole("tab", { name: "House style" }));
    act(() => {
      useSelectionStore.setState({ selection: { kind: "single", elementId: "text-frame/title" } });
    });
    expect(screen.getByRole("tab", { name: "House style" }).getAttribute("aria-selected")).toBe("true");
    expect(screen.getByTestId("house-style-mode")).toBeTruthy();
  });
  it("offers selection properties as a left-panel tab", async () => {
    const user = userEvent.setup();
    renderPanel();

    const selectionTab = await screen.findByRole("tab", { name: "Selection" });
    await user.click(selectionTab);
    expect(selectionTab.getAttribute("aria-selected")).toBe("true");
  });

  it("shows a selected slur in the Selection tab until another tab is chosen", async () => {
    const user = userEvent.setup();
    const panel = (slurId: string | null) => (
      <TooltipPrimitives.Provider delayDuration={0}>
        <DocumentProvider>
          <WithScore>
            <EngraveLeftPanel
              score={SCORE}
              activeScoreIndex={0}
              onInstrumentNameDisplayChange={vi.fn()}
              onAutoHideEmptyPartsChange={vi.fn()}
              selectedBreakKind={null}
              hasLayoutOverrides={false}
              onRemoveSelectedBreak={vi.fn()}
              onResetAll={vi.fn()}
              slur={{ id: slurId, shape: {}, onChange: vi.fn(), onReset: vi.fn(), onDeselect: vi.fn() }}
            />
          </WithScore>
        </DocumentProvider>
      </TooltipPrimitives.Provider>
    );
    const { rerender } = render(panel(null));
    expect((await screen.findByRole("tab", { name: "Layout" })).getAttribute("aria-selected")).toBe("true");

    rerender(panel("slur/e1/e2"));
    expect(screen.getByRole("tab", { name: "Selection" }).getAttribute("aria-selected")).toBe("true");
    expect(screen.getByTestId("slur-properties-panel").textContent).toContain("e1 → e2");

    await user.click(screen.getByRole("tab", { name: "Layout" }));
    expect(screen.queryByTestId("slur-properties-panel")).toBeNull();

    rerender(panel("slur/e3/e4"));
    expect(screen.getByTestId("slur-properties-panel").textContent).toContain("e3 → e4");
  });

  it("manages forced breaks from the Layouts tab", async () => {
    const user = userEvent.setup();
    const { onRemoveSelectedBreak, onResetAll } = renderPanel();

    await user.click(await screen.findByRole("tab", { name: "Layout" }));
    await user.click(screen.getByRole("button", { name: "Systems and breaks" }));
    expect(screen.getByText("Page break after measure 12.")).toBeTruthy();

    await user.click(screen.getByRole("button", { name: "Remove" }));
    expect(onRemoveSelectedBreak).toHaveBeenCalledOnce();

    await user.click(screen.getByRole("button", { name: "Reset all" }));
    expect(screen.getByText("Reset all layout overrides?")).toBeTruthy();
    await user.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Reset all" }));
    expect(onResetAll).toHaveBeenCalledOnce();
  });

  it("edits instrument labels in a category separate from systems and breaks", async () => {
    const user = userEvent.setup();
    const { onInstrumentNameDisplayChange } = renderPanel();

    await user.click(await screen.findByRole("tab", { name: "Layout" }));
    const systems = screen.getByRole("button", { name: "Systems and breaks" });
    await user.click(systems);
    expect(screen.queryByRole("combobox", { name: "First system" })).toBeNull();
    await user.click(systems);

    await user.click(screen.getByRole("button", { name: "Instrument Labels", exact: true }));
    expect(systems.getAttribute("aria-expanded")).toBe("false");
    await user.click(screen.getByRole("combobox", { name: "First system" }));
    await user.click(await screen.findByRole("option", { name: "Hidden" }));

    expect(onInstrumentNameDisplayChange).toHaveBeenCalledWith({
      firstSystem: "hidden",
      subsequentSystems: "short",
    });
  });

  it("reports preserved part labels in Review and resets them to the part house style", async () => {
    const user = userEvent.setup();
    const source = structuredClone(SCORE);
    source.scores = [{ name: "Violoncellos", layout: "wind.flutes.flute", pageSetupRole: "part" }];
    const handle = renderLivePanel(source);
    expect(await screen.findByText("1 custom setting on Violoncellos")).toBeTruthy();

    await user.click(screen.getByRole("button", { name: "Review", exact: true }));
    const review = screen.getByRole("dialog", { name: "Custom layout settings" });
    expect(within(review).getByText("Instrument labels")).toBeTruthy();
    await user.click(within(review).getByRole("button", { name: "Reset", exact: true }));
    await user.click(within(review).getByRole("button", { name: "Done" }));

    expect(screen.getByText("Violoncellos follows its profile and the house style")).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Instrument Labels", exact: true }));
    expect(screen.getByRole("combobox", { name: "First system" }).textContent).toContain("Hidden");
    expect(screen.getByRole("combobox", { name: "Later systems" }).textContent).toContain("Hidden");
    expect(screen.getByText("Follows the house style.")).toBeTruthy();
    const updated = handle.store!.getState().workingScore!;
    const reopened = parseMnx(serializeMnx(updated));
    expect(layoutOverrides(reopened, 0).total).toBe(0);
  });

  it("preserves an embedded draft across equivalent parent rerenders", async () => {
    const user = userEvent.setup();
    const setup = {
      width: 210,
      height: 297,
      orientation: "portrait" as const,
      margins: { top: 15, right: 15, bottom: 15, left: 15 },
      spatiumMm: 1.25,
    };
    const { rerender } = render(
      <PageSetupDialog embedded initialSetup={setup} onApply={() => {}} onResetToDefault={() => {}} />,
    );
    const width = screen.getByRole("textbox", { name: "Width (mm)" }) as HTMLInputElement;
    expect(screen.getByRole("radiogroup", { name: "Orientation" })).toBeTruthy();
    await user.clear(width);
    await user.type(width, "250");

    rerender(
      <PageSetupDialog
        embedded
        initialSetup={{ ...setup, margins: { ...setup.margins } }}
        onApply={() => {}}
        onResetToDefault={() => {}}
      />,
    );

    expect(width.value).toBe("250");
  });
});
