// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";
import { useEffect, type ReactNode } from "react";
import { cleanup, render, screen, fireEvent, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { Score } from "@viritura/core";
import { parseMnx, serializeMnx } from "@viritura/format";
import { getGlobalPerfTracker } from "@viritura/renderer";
import { Button, TooltipPrimitives } from "@viritura/ui";
import { NotationInspector } from "../components/NotationInspector";
import { TempoSection } from "../components/inspector/TempoSection";
import { sectionForElementType } from "../components/inspector/notationInspectorMeta";
import {
  DocumentProvider,
  useDocument,
  useDocumentActions,
  useDocumentStore,
  useDocumentStoreApi,
} from "../store/DocumentContext";
import { HistoryProvider } from "../store/HistoryContext";
import { useHistoryStore } from "../store/historyStore";
import { useMnxChangeReporter } from "../app/useMnxChangeReporter";
import { useSelectionActions, resetSelectionStore } from "../store/selectionStore";
import { lyricElementId } from "../score/ElementPath";

// Primitives (Button, IconButton, …) wrap their rendered DOM in <Tooltip>
// when a `tooltip` prop is set; the hoisted TooltipPrimitives.Provider that
// runs in AppShell / Storybook doesn't run in tests, so each test that mounts
// a primitive with a tooltip needs to set one up.
function withProviders(children: ReactNode) {
  return (
    <TooltipPrimitives.Provider delayDuration={0}>
      <DocumentProvider>{children}</DocumentProvider>
    </TooltipPrimitives.Provider>
  );
}

function buildScore(): Score {
  return {
    mnx: { version: 1 },
    global: {
      measures: [{ id: "m1", key: { fifths: 0 } }],
      lyrics: {
        lineMetadata: {
          "verse-a": { label: "Verse 1", lang: "en" },
          translation: { label: "Translation", lang: "fr" },
        },
        lineOrder: ["verse-a", "translation"],
      },
    },
    parts: [
      {
        name: "Piano",
        staves: 2,
        measures: [
          {
            measureRepeat: { number: 2 },
            expressions: [
              {
                type: "expression",
                text: [{ text: "Play freely", style: { weight: "bold" } }],
                position: { fraction: [1, 4] },
                placement: "above",
                manualOffset: [2, -1],
              },
            ],
            arpeggios: [
              {
                position: { fraction: [0, 1] },
                span: { start: "n1", end: "n2" },
                direction: "auto",
                arrow: false,
              },
            ],
            pedals: [
              {
                type: "sustain",
                style: "text",
                position: { fraction: [0, 1] },
                end: { measure: "m1", position: { fraction: [1, 2] } },
              },
            ],
            ottavas: [
              {
                value: 1,
                position: { fraction: [0, 1] },
                end: { measure: "m1", position: { fraction: [1, 2] } },
              },
            ],
            sequences: [
              {
                voice: "upper",
                content: [
                  {
                    type: "event",
                    id: "ev1",
                    duration: { base: "quarter" },
                    notes: [
                      { id: "n1", pitch: { step: "C", octave: 4 }, ties: [{ target: "n2" }] },
                      { id: "n1b", pitch: { step: "E", octave: 4 } },
                    ],
                    slurs: [{ target: "ev2", lineType: "solid" }],
                    glissandos: [{ target: "ev2", kind: "portamento", style: "straight", text: "port." }],
                    fermata: { symbol: "normal" },
                    markings: {
                      breath: { symbol: "comma" },
                      tremolo: { marks: 2 },
                      bowDirection: { direction: "down" },
                      fermata: { shape: "normal" },
                      trill: { accidental: 1 },
                      ornaments: ["turn"],
                      fingerings: [{ finger: 1 }],
                    },
                    lyrics: { lines: { "verse-a": { text: "Sing" } } },
                  },
                  {
                    type: "event",
                    id: "ev2",
                    duration: { base: "quarter" },
                    notes: [{ id: "n2", pitch: { step: "C", octave: 4 } }],
                  },
                  {
                    type: "event",
                    id: "ev3",
                    duration: { base: "quarter" },
                    notes: [{ id: "n3", pitch: { step: "G", octave: 4 } }],
                  },
                ],
              },
              {
                voice: "2",
                content: [
                  {
                    type: "event",
                    id: "rest1",
                    duration: { base: "whole" },
                    rest: {},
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

function Harness({
  elementId,
  staves = 2,
  initialScore,
  tuplet = false,
}: {
  elementId?: string;
  staves?: number;
  initialScore?: Score;
  tuplet?: boolean;
}) {
  const { loadScore } = useDocumentActions();
  const { score, mnxJson } = useDocument();
  const { selectElement } = useSelectionActions();

  useEffect(() => {
    const initial = initialScore ? structuredClone(initialScore) : buildScore();
    initial.parts[0]!.staves = staves;
    if (tuplet) {
      initial.parts[0]!.measures[0]!.sequences[0]!.content.push({
        type: "tuplet",
        inner: { multiple: 3, duration: { base: "eighth" } },
        outer: { multiple: 2, duration: { base: "eighth" } },
        content: [
          { type: "event", duration: { base: "eighth" }, notes: [{ pitch: { step: "C", octave: 4 } }] },
          { type: "event", duration: { base: "eighth" }, notes: [{ pitch: { step: "D", octave: 4 } }] },
          { type: "event", duration: { base: "eighth" }, notes: [{ pitch: { step: "E", octave: 4 } }] },
        ],
      });
    }
    loadScore(initial, "test.mnx");
    if (elementId) {
      selectElement(elementId);
    }
  }, [loadScore, selectElement, elementId, staves, initialScore, tuplet]);

  return (
    <>
      <NotationInspector />
      <output data-testid="score-snapshot">{JSON.stringify(score)}</output>
      <output data-testid="mnx-snapshot">{mnxJson}</output>
    </>
  );
}

function WorkingScoreSnapshot() {
  const score = useDocumentStore((state) => state.workingScore);
  return <output data-testid="working-score-snapshot">{JSON.stringify(score)}</output>;
}

describe("harp pedal notation properties", () => {
  afterEach(() => {
    cleanup();
    resetSelectionStore();
  });

  function harpScore(): Score {
    const score = buildScore();
    const harp = structuredClone(score.parts[0]!);
    harp.name = "Harp";
    harp._x = { viritura: { instrumentId: "pluck.harp" } };
    harp.measures.push(structuredClone(harp.measures[0]!));
    harp.measures[1]!.harpPedals = [
      {
        id: "selected-setting",
        position: { fraction: [1, 4] },
        tuning: { D: -1, C: 0, B: 0, E: 0, F: 0, G: 1, A: -1 },
        source: "calculated",
        manualOffset: [2, -1],
        avoidCollisions: false,
      },
      {
        id: "other-setting",
        position: { fraction: [1, 2] },
        tuning: { D: 0, C: 0, B: 0, E: 0, F: 0, G: 0, A: 0 },
      },
    ];
    score.parts.push(harp);
    score.global.measures.push({ id: "m2", time: { count: 4, unit: 4 } });
    return score;
  }

  it("resolves score-wide pedal IDs and persists display and staff placement without changing tuning", async () => {
    const user = userEvent.setup();
    const initialScore = harpScore();
    render(withProviders(<Harness initialScore={initialScore} elementId="harpPedal/selected-setting" />));
    const snapshot = () => JSON.parse(screen.getByTestId("score-snapshot").textContent!) as Score;
    const selected = () => snapshot().parts[1]!.measures[1]!.harpPedals![0]!;
    const choose = async (control: string, option: string) => {
      await user.click(await screen.findByRole("combobox", { name: control }));
      await user.click(screen.getByRole("option", { name: option, exact: true }));
    };
    const display = await screen.findByRole("combobox", { name: "Harp pedal display" });
    const loadedScore = snapshot();
    expect(display.textContent).toContain("Pedal diagram");
    expect(screen.getByRole("combobox", { name: "Harp pedal placement" }).textContent).toContain("Automatic");
    expect(screen.getByRole("combobox", { name: "Harp pedal staff" }).textContent).toContain("Automatic");
    for (const [label, value] of [
      ["Note names", "names"],
      ["Changes only", "changes"],
      ["Pedal diagram", "diagram"],
    ]) {
      await choose("Harp pedal display", label!);
      expect(selected().display).toBe(value);
    }
    for (const placement of ["Above", "Between staves", "Below"]) {
      await choose("Harp pedal placement", placement);
      expect(selected().placement).toBe(placement === "Between staves" ? "between" : placement.toLowerCase());
    }
    await choose("Harp pedal staff", "Staff 2");
    expect(selected().staff).toBe(2);
    let persisted = parseMnx(JSON.parse(screen.getByTestId("mnx-snapshot").textContent!));
    expect(persisted.parts[1]!.measures[1]!.harpPedals).toEqual(snapshot().parts[1]!.measures[1]!.harpPedals);
    await choose("Harp pedal placement", "Automatic");
    await choose("Harp pedal staff", "Automatic");
    expect(selected()).not.toHaveProperty("placement");
    expect(selected()).not.toHaveProperty("staff");
    expect(selected()).toEqual({ ...initialScore.parts[1]!.measures[1]!.harpPedals![0], display: "diagram" });
    expect(snapshot().parts[0]).toEqual(loadedScore.parts[0]);
    expect(snapshot().parts[1]!.measures[1]!.harpPedals![1]).toEqual(
      initialScore.parts[1]!.measures[1]!.harpPedals![1],
    );
    persisted = parseMnx(JSON.parse(screen.getByTestId("mnx-snapshot").textContent!));
    expect(persisted.parts[1]!.measures[1]!.harpPedals![0]).toEqual(selected());
  });

  it("omits unavailable staff choices for a single-staff harp", async () => {
    const score = harpScore();
    score.parts[1]!.staves = 1;
    render(withProviders(<Harness initialScore={score} elementId="harpPedal/selected-setting" />));
    const user = userEvent.setup();
    await user.click(await screen.findByRole("combobox", { name: "Harp pedal placement" }));
    expect(screen.queryByRole("option", { name: "Between staves" })).toBeNull();
    expect(screen.queryByRole("combobox", { name: "Harp pedal staff" })).toBeNull();
  });

  it("shows previously saved display and placement settings", async () => {
    const score = harpScore();
    Object.assign(score.parts[1]!.measures[1]!.harpPedals![0]!, {
      display: "changes",
      placement: "between",
      staff: 2,
    });
    render(withProviders(<Harness initialScore={score} elementId="harpPedal/selected-setting" />));
    expect((await screen.findByRole("combobox", { name: "Harp pedal display" })).textContent).toContain("Changes only");
    expect(screen.getByRole("combobox", { name: "Harp pedal placement" }).textContent).toContain("Between staves");
    expect(screen.getByRole("combobox", { name: "Harp pedal staff" }).textContent).toContain("Staff 2");
  });

  it.each(["tuplet1", "imported/tuplet42"])("edits a pedal whose ID is %s", async (id) => {
    const score = harpScore();
    score.parts[1]!.measures[1]!.harpPedals![0]!.id = id;
    const user = userEvent.setup();
    render(withProviders(<Harness initialScore={score} elementId={`harpPedal/${id}`} />));
    await user.click(await screen.findByRole("combobox", { name: "Harp pedal display" }));
    await user.click(screen.getByRole("option", { name: "Changes only", exact: true }));
    const updated = JSON.parse(screen.getByTestId("score-snapshot").textContent!) as Score;
    expect(updated.parts[1]!.measures[1]!.harpPedals![0]).toMatchObject({ id, display: "changes" });
  });

  it("composes pedal property changes while the previous layout is pending", async () => {
    const perf = getGlobalPerfTracker();
    const previousLayout = perf.fastLayoutCallback;
    let finishLayout!: () => void;
    const pendingLayout = new Promise<void>((resolve) => {
      finishLayout = resolve;
    });
    perf.fastLayoutCallback = () => pendingLayout;
    try {
      const score = harpScore();
      const user = userEvent.setup();
      render(
        withProviders(
          <>
            <Harness initialScore={score} elementId="harpPedal/selected-setting" />
            <WorkingScoreSnapshot />
          </>,
        ),
      );
      await user.click(await screen.findByRole("combobox", { name: "Harp pedal display" }));
      await user.click(screen.getByRole("option", { name: "Note names", exact: true }));
      await user.click(screen.getByRole("combobox", { name: "Harp pedal placement" }));
      await user.click(screen.getByRole("option", { name: "Above", exact: true }));
      await user.click(screen.getByRole("combobox", { name: "Harp pedal staff" }));
      await user.click(screen.getByRole("option", { name: "Staff 2", exact: true }));

      const working = JSON.parse(screen.getByTestId("working-score-snapshot").textContent!) as Score;
      const painted = JSON.parse(screen.getByTestId("score-snapshot").textContent!) as Score;
      expect(painted.parts[1]!.measures[1]!.harpPedals![0]!.display).toBeUndefined();
      expect(working.parts[1]!.measures[1]!.harpPedals![0]).toMatchObject({
        display: "names",
        placement: "above",
        staff: 2,
      });
      finishLayout();
      await waitFor(() => {
        const published = JSON.parse(screen.getByTestId("score-snapshot").textContent!) as Score;
        expect(published.parts[1]!.measures[1]!.harpPedals![0]).toMatchObject({
          display: "names",
          placement: "above",
          staff: 2,
        });
      });
    } finally {
      finishLayout();
      perf.fastLayoutCallback = previousLayout;
    }
  });

  it("undoes and redoes a harp-pedal display change", async () => {
    const user = userEvent.setup();
    render(withProviders(<HistoryHarness initialScore={harpScore()} elementId="harpPedal/selected-setting" />));
    await user.click(await screen.findByRole("combobox", { name: "Harp pedal display" }));
    await user.click(screen.getByRole("option", { name: "Changes only", exact: true }));
    const undo = screen.getByRole("button", { name: "Undo inspector edit" });
    await waitFor(() => expect(undo).toHaveProperty("disabled", false));
    await user.click(undo);
    await waitFor(() =>
      expect(screen.getByRole("combobox", { name: "Harp pedal display" }).textContent).toContain("Pedal diagram"),
    );
    const redo = screen.getByRole("button", { name: "Redo inspector edit" });
    await waitFor(() => expect(redo).toHaveProperty("disabled", false));
    await user.click(redo);
    await waitFor(() =>
      expect(screen.getByRole("combobox", { name: "Harp pedal display" }).textContent).toContain("Changes only"),
    );
  });

  it("does not show harp controls for a stale pedal ID or another marking", async () => {
    const score = harpScore();
    const { rerender } = render(withProviders(<Harness initialScore={score} elementId="harpPedal/missing-setting" />));
    await screen.findByText("No current selection");
    expect(screen.queryByRole("combobox", { name: "Harp pedal display" })).toBeNull();
    rerender(withProviders(<Harness initialScore={score} elementId="p0/m0/pedal0" />));
    await screen.findByRole("combobox", { name: "Pedal line style" });
    expect(screen.queryByRole("combobox", { name: "Harp pedal display" })).toBeNull();
  });
});

describe("shared system instruction Properties", () => {
  afterEach(() => {
    cleanup();
    resetSelectionStore();
  });

  it.each(["system text", "legacy tempo"])(
    "edits %s through one shared section without losing other anchors",
    async (kind) => {
      const initialScore = buildScore();
      const measure = initialScore.global.measures[0]!;
      const marking = { bpm: 90, value: { base: "quarter" as const }, text: [{ text: "Broadly" }] };
      const other = { bpm: 60, value: { base: "half" as const }, location: { fraction: [3, 4] as [number, number] } };
      const frame = { border: "solid" as const, padding: 0.5 };
      measure.tempos = kind === "legacy tempo" ? [marking, other] : [other];
      if (kind === "system text")
        measure.systemText = [
          {
            id: "shared",
            text: marking.text,
            position: { fraction: [0, 1] },
            placement: "below",
            frame,
            tempo: { bpm: marking.bpm, value: marking.value },
          },
        ];
      render(
        withProviders(
          <Harness
            initialScore={initialScore}
            elementId={kind === "system text" ? "m0/systemText/shared" : "m0/tempo0"}
          />,
        ),
      );
      const toggle = await screen.findByRole("checkbox", { name: "Set tempo", exact: true });
      expect(screen.getAllByRole("textbox", { name: "Printed text", exact: true })).toHaveLength(1);
      fireEvent.click(toggle);
      await waitFor(() => expect(screen.queryByRole("spinbutton", { name: "BPM", exact: true })).toBeNull());
      const snapshot = () =>
        (JSON.parse(screen.getByTestId("score-snapshot").textContent!) as Score).global.measures[0]!;
      expect(snapshot().tempos).toEqual([other]);
      expect(snapshot().systemText).toHaveLength(1);
      expect(snapshot().systemText![0]!.tempo).toBeUndefined();
      expect(snapshot().systemText![0]!.text[0]).toMatchObject({ text: "Broadly" });
      if (kind === "system text") expect(snapshot().systemText![0]).toMatchObject({ frame, placement: "below" });
      fireEvent.click(screen.getByRole("checkbox", { name: "Set tempo", exact: true }));
      expect(snapshot().systemText![0]!.tempo?.bpm).toBe(120);
      const persisted = parseMnx(JSON.parse(screen.getByTestId("mnx-snapshot").textContent!));
      expect(persisted.global.measures[0]!.systemText).toEqual(snapshot().systemText);
    },
  );
});

describe("note, rest, and expression positioning controls", () => {
  afterEach(() => {
    cleanup();
    resetSelectionStore();
  });

  it.each(["p0/m0/s0/ev1/n0", "p0/m0/s0/ev1"])(
    "edits and clears a pitched-note enclosure for %s",
    async (elementId) => {
      const user = userEvent.setup();
      render(withProviders(<Harness elementId={elementId} />));

      const enclosure = within(await screen.findByRole("radiogroup", { name: "Note enclosure" }));
      expect(enclosure.getByRole("radio", { name: "None" }).getAttribute("aria-checked")).toBe("true");
      expect(screen.queryByRole("combobox", { name: "Slide in" })).toBeNull();
      expect(screen.queryByRole("combobox", { name: "Slide out" })).toBeNull();
      await user.click(enclosure.getByRole("radio", { name: "Parentheses", exact: true }));
      expect(enclosure.getByRole("radio", { name: "Parentheses" }).getAttribute("aria-checked")).toBe("true");
      expect(enclosure.getByRole("radio", { name: "Parentheses" }).tabIndex).toBe(0);
      expect(enclosure.getByRole("radio", { name: "None" }).tabIndex).toBe(-1);
      const currentScore = () => JSON.parse(screen.getByTestId("score-snapshot").textContent!) as Score;
      await waitFor(() => {
        expect(currentScore().parts[0]!.measures[0]!.sequences[0]!.content[0]!.notes![0]!.markings?.enclosure).toEqual({
          symbol: "parentheses",
        });
      });
      const persisted = parseMnx(JSON.parse(screen.getByTestId("mnx-snapshot").textContent!));
      expect(persisted.parts[0]!.measures[0]!.sequences[0]!.content[0]!.notes![0]!.markings?.enclosure).toEqual({
        symbol: "parentheses",
      });
      expect(persisted.parts[0]!.measures[0]!.sequences[0]!.content[0]!.notes![1]!.markings?.enclosure).toEqual(
        elementId.endsWith("/n0") ? undefined : { symbol: "parentheses" },
      );

      await user.click(enclosure.getByRole("radio", { name: "None", exact: true }));
      await waitFor(() => {
        expect(currentScore().parts[0]!.measures[0]!.sequences[0]!.content[0]!.notes![0]!.markings).toBeUndefined();
        expect(currentScore().parts[0]!.measures[0]!.sequences[0]!.content[0]!.notes![1]!.markings).toBeUndefined();
      });
    },
  );

  it("edits an enclosure when a kit-note event is selected", async () => {
    const user = userEvent.setup();
    const initialScore = buildScore();
    const event = initialScore.parts[0]!.measures[0]!.sequences[0]!.content[1]!;
    if (event.type !== "event") throw new Error("Expected note event");
    initialScore.parts[0]!.kit = { kick: { staffPosition: -4 } };
    delete event.notes;
    event.kitNotes = [{ id: "kick-hit", kitComponent: "kick" }];
    render(withProviders(<Harness elementId="p0/m0/s0/ev2" initialScore={initialScore} />));

    const enclosure = within(await screen.findByRole("radiogroup", { name: "Note enclosure" }));
    await user.click(enclosure.getByRole("radio", { name: "Brackets", exact: true }));
    await waitFor(() => {
      const persisted = parseMnx(JSON.parse(screen.getByTestId("mnx-snapshot").textContent!));
      const updated = persisted.parts[0]!.measures[0]!.sequences[0]!.content[1]!;
      if (updated.type !== "event") throw new Error("Expected note event");
      expect(updated.kitNotes![0]!.markings?.enclosure).toEqual({ symbol: "brackets" });
    });
    expect(screen.queryByRole("combobox", { name: "Slide in" })).toBeNull();
  });

  it("edits an enclosure on a kit note without changing the pitched notes", async () => {
    const user = userEvent.setup();
    const initialScore = buildScore();
    const event = initialScore.parts[0]!.measures[0]!.sequences[0]!.content[0]!;
    if (event.type !== "event") throw new Error("Expected note event");
    initialScore.parts[0]!.kit = { kick: { staffPosition: -4 } };
    event.kitNotes = [{ id: "kick-hit", kitComponent: "kick" }];
    render(withProviders(<Harness elementId="p0/m0/s0/ev1/n2" initialScore={initialScore} />));

    const enclosure = within(await screen.findByRole("radiogroup", { name: "Note enclosure" }));
    await user.click(enclosure.getByRole("radio", { name: "Brackets", exact: true }));
    await waitFor(() => {
      const updated = (JSON.parse(screen.getByTestId("score-snapshot").textContent!) as Score).parts[0]!.measures[0]!
        .sequences[0]!.content[0]!;
      if (updated.type !== "event") throw new Error("Expected note event");
      expect(updated.kitNotes![0]!.markings?.enclosure).toEqual({ symbol: "brackets" });
      expect(updated.notes![0]!.markings).toBeUndefined();
    });
    const persisted = parseMnx(JSON.parse(screen.getByTestId("mnx-snapshot").textContent!));
    const persistedEvent = persisted.parts[0]!.measures[0]!.sequences[0]!.content[0]!;
    if (persistedEvent.type !== "event") throw new Error("Expected note event");
    expect(persistedEvent.kitNotes![0]!.markings?.enclosure).toEqual({ symbol: "brackets" });
  });

  it("edits enclosures on ordinary and full-measure rests", async () => {
    const user = userEvent.setup();
    const currentScore = () => JSON.parse(screen.getByTestId("score-snapshot").textContent!) as Score;

    render(withProviders(<Harness elementId="p0/m0/s1/rest1" />));
    const enclosure = within(await screen.findByRole("radiogroup", { name: "Rest enclosure" }));
    await user.click(enclosure.getByRole("radio", { name: "Parentheses", exact: true }));
    await waitFor(() => {
      expect(currentScore().parts[0]!.measures[0]!.sequences[1]!.content[0]!.rest?.markings?.enclosure).toEqual({
        symbol: "parentheses",
      });
    });
    let persisted = parseMnx(JSON.parse(screen.getByTestId("mnx-snapshot").textContent!));
    expect(persisted.parts[0]!.measures[0]!.sequences[1]!.content[0]!.rest?.markings?.enclosure).toEqual({
      symbol: "parentheses",
    });

    cleanup();
    resetSelectionStore();
    const initialScore = buildScore();
    initialScore.parts[0]!.measures[0]!.sequences[1]!.content = [];
    initialScore.parts[0]!.measures[0]!.sequences[1]!.fullMeasure = {
      visualDuration: { base: "whole" },
    };
    render(withProviders(<Harness elementId="p0/m0/s1/__auto_m0_v1_e0" initialScore={initialScore} />));
    const fullMeasureEnclosure = within(await screen.findByRole("radiogroup", { name: "Rest enclosure" }));
    await user.click(fullMeasureEnclosure.getByRole("radio", { name: "Brackets", exact: true }));
    await waitFor(() => {
      expect(currentScore().parts[0]!.measures[0]!.sequences[1]!.fullMeasure?.markings?.enclosure).toEqual({
        symbol: "brackets",
      });
    });
    persisted = parseMnx(JSON.parse(screen.getByTestId("mnx-snapshot").textContent!));
    expect(persisted.parts[0]!.measures[0]!.sequences[1]!.fullMeasure?.markings?.enclosure).toEqual({
      symbol: "brackets",
    });
    await user.keyboard("{ArrowLeft}");
    expect(fullMeasureEnclosure.getByRole("radio", { name: "Parentheses" }).getAttribute("aria-checked")).toBe("true");
    expect(document.activeElement).toBe(fullMeasureEnclosure.getByRole("radio", { name: "Parentheses" }));
    await user.click(fullMeasureEnclosure.getByRole("radio", { name: "None" }));
    expect(currentScore().parts[0]!.measures[0]!.sequences[1]!.fullMeasure?.markings).toBeUndefined();
  });

  it("edits and resets expression placement, staff, and voice", async () => {
    const user = userEvent.setup();
    render(withProviders(<Harness elementId="p0/m0/expr0" />));
    const currentExpression = () =>
      (JSON.parse(screen.getByTestId("score-snapshot").textContent!) as Score).parts[0]!.measures[0]!.expressions![0]!;

    await user.click(await screen.findByRole("combobox", { name: "Expression placement" }));
    await user.click(screen.getByRole("option", { name: "Below", exact: true }));
    await user.click(screen.getByRole("combobox", { name: "Expression staff" }));
    await user.click(screen.getByRole("option", { name: "Staff 2", exact: true }));
    await user.click(screen.getByRole("combobox", { name: "Expression voice" }));
    await user.click(screen.getByRole("option", { name: "2", exact: true }));
    await waitFor(() => {
      expect(currentExpression()).toMatchObject({ placement: "below", staff: 2, voice: "2" });
    });
    let persisted = parseMnx(JSON.parse(screen.getByTestId("mnx-snapshot").textContent!));
    expect(persisted.parts[0]!.measures[0]!.expressions![0]).toMatchObject({
      placement: "below",
      staff: 2,
      voice: "2",
    });

    await user.click(screen.getByRole("combobox", { name: "Expression placement" }));
    await user.click(screen.getByRole("option", { name: "Automatic", exact: true }));
    await user.click(screen.getByRole("combobox", { name: "Expression staff" }));
    await user.click(screen.getByRole("option", { name: "All staves", exact: true }));
    await user.click(screen.getByRole("combobox", { name: "Expression voice" }));
    await user.click(screen.getByRole("option", { name: "All voices", exact: true }));
    await waitFor(() => {
      expect(currentExpression()).not.toHaveProperty("placement");
      expect(currentExpression()).not.toHaveProperty("staff");
      expect(currentExpression()).not.toHaveProperty("voice");
    });
    persisted = parseMnx(JSON.parse(screen.getByTestId("mnx-snapshot").textContent!));
    expect(persisted.parts[0]!.measures[0]!.expressions![0]).not.toHaveProperty("placement");
    expect(persisted.parts[0]!.measures[0]!.expressions![0]).not.toHaveProperty("staff");
    expect(persisted.parts[0]!.measures[0]!.expressions![0]).not.toHaveProperty("voice");
  });
});

describe("staff text frame Properties", () => {
  afterEach(() => {
    cleanup();
    resetSelectionStore();
  });

  it("toggles Erase background without changing text or attachment and persists both boolean values", async () => {
    render(withProviders(<Harness elementId="p0/m0/expr0" />));
    const region = await screen.findByRole("region", { name: "Staff text frame" });
    const checkbox = within(region).getByRole("checkbox", { name: "Erase background" });
    const snapshot = () => JSON.parse(screen.getByTestId("score-snapshot").textContent!) as Score;
    const original = snapshot().parts[0].measures[0].expressions![0];
    expect(checkbox).toHaveProperty("checked", false);
    expect(original.frame).toBeUndefined();
    for (const eraseBackground of [true, false]) {
      fireEvent.click(checkbox);
      expect(checkbox).toHaveProperty("checked", eraseBackground);
      expect(snapshot().parts[0].measures[0].expressions![0]).toEqual({
        ...original,
        frame: { eraseBackground },
      });
      const persisted = parseMnx(JSON.parse(screen.getByTestId("mnx-snapshot").textContent!));
      expect(persisted.parts[0].measures[0].expressions![0].frame).toEqual({ eraseBackground });
    }
    fireEvent.click(within(region).getByRole("button", { name: "Reset frame" }));
    expect(checkbox).toHaveProperty("checked", false);
    expect(snapshot().parts[0].measures[0].expressions![0]).toEqual(original);
  });

  it("adds presentation without replacing rich text or musical attachment, then resets it", async () => {
    render(withProviders(<Harness elementId="p0/m0/expr0" />));
    const frame = await screen.findByRole("region", { name: "Staff text frame" });
    const snapshot = () => JSON.parse(screen.getByTestId("score-snapshot").textContent!) as Score;
    const original = snapshot().parts[0].measures[0].expressions![0];
    const width = within(frame).getByLabelText("Fixed width (sp)");
    expect(width).toHaveProperty("value", "");
    fireEvent.change(width, { target: { value: "12" } });
    fireEvent.blur(width);
    fireEvent.click(within(frame).getByRole("radio", { name: "Solid" }));
    const padding = within(frame).getByLabelText("Padding (sp)");
    fireEvent.change(padding, { target: { value: "1.5" } });
    fireEvent.keyDown(padding, { key: "Enter" });
    const alignment = within(frame).getByRole("radiogroup", { name: "Frame alignment" });
    fireEvent.click(within(alignment).getByRole("radio", { name: "Center" }));
    const paragraphs = within(frame).getByRole("radiogroup", { name: "Paragraph justification" });
    fireEvent.click(within(paragraphs).getByRole("radio", { name: "Justify" }));
    expect(snapshot().parts[0].measures[0].expressions![0]).toEqual({
      ...original,
      frame: {
        width: { unit: "staffSpaces", value: 12 },
        border: "solid",
        padding: 1.5,
        horizontalAlignment: "center",
        paragraphJustification: "justify",
      },
    });
    fireEvent.click(within(frame).getByRole("button", { name: "Reset frame" }));
    expect(snapshot().parts[0].measures[0].expressions![0]).toEqual(original);
  });

  it("supports undo and redo of frame properties", async () => {
    render(withProviders(<HistoryHarness elementId="p0/m0/expr0" />));
    await screen.findByRole("region", { name: "Staff text frame" });
    const width = screen.getByLabelText("Fixed width (sp)");
    fireEvent.change(width, { target: { value: "20" } });
    fireEvent.blur(width);
    await waitFor(() =>
      expect((screen.getByRole("button", { name: "Undo inspector edit" }) as HTMLButtonElement).disabled).toBe(false),
    );
    fireEvent.click(screen.getByRole("button", { name: "Undo inspector edit" }));
    await waitFor(() => expect(screen.getByLabelText("Fixed width (sp)")).toHaveProperty("value", ""));
    fireEvent.click(screen.getByRole("button", { name: "Redo inspector edit" }));
    await waitFor(() => expect(screen.getByLabelText("Fixed width (sp)")).toHaveProperty("value", "20"));
  });

  it.each([false, true])(
    "switches Staff/Page with one undo step and restores the attachment (explicit view=%s)",
    async (withPageFrames) => {
      const user = userEvent.setup();
      render(withProviders(<HistoryHarness elementId="p0/m0/expr0" withPageFrames={withPageFrames} />));
      await screen.findByRole("region", { name: "Staff text frame" });
      const snapshot = () => JSON.parse(screen.getByTestId("score-snapshot").textContent!) as Score;
      const original = snapshot().parts[0]!.measures[0]!.expressions![0]!;
      await user.click(screen.getByRole("combobox", { name: "Position relative to" }));
      await user.click(screen.getByRole("option", { name: "Page", exact: true }));
      await screen.findByRole("combobox", { name: "Page anchor" });
      expect(snapshot().parts[0]!.measures[0]!.expressions).toBeUndefined();
      expect(snapshot().scores![0]!.textFrames).toHaveLength(1);
      await waitFor(() =>
        expect(screen.getByRole("button", { name: "Undo inspector edit" })).toHaveProperty("disabled", false),
      );
      fireEvent.click(screen.getByRole("button", { name: "Undo inspector edit" }));
      await waitFor(() => expect(snapshot().parts[0]!.measures[0]!.expressions![0]).toEqual(original));
      expect(snapshot().scores?.[0]?.textFrames).toBeUndefined();
      fireEvent.click(screen.getByRole("button", { name: "Redo inspector edit" }));
      await waitFor(() => expect(snapshot().scores![0]!.textFrames).toHaveLength(1));
      await user.click(await screen.findByRole("combobox", { name: "Position relative to" }));
      await user.click(screen.getByRole("option", { name: "Staff", exact: true }));
      await screen.findByRole("region", { name: "Staff text frame" });
      expect(snapshot().parts[0]!.measures[0]!.expressions![0]).toMatchObject({
        position: original.position,
        manualOffset: original.manualOffset,
        text: [{ text: "Play freely", style: { weight: "bold", fontStyle: "normal" } }],
      });
      expect(snapshot().scores![0]!.textFrames).toBeUndefined();
    },
  );

  it("clears width back to auto without resetting the other frame properties", async () => {
    render(withProviders(<Harness elementId="p0/m0/expr0" />));
    const region = await screen.findByRole("region", { name: "Staff text frame" });
    const ui = within(region);
    const width = ui.getByLabelText("Fixed width (sp)");
    expect(ui.queryByRole("radio", { name: "Justify" })).toBeNull();
    fireEvent.change(width, { target: { value: "15" } });
    fireEvent.blur(width);
    expect(ui.getByRole("radio", { name: "Justify" })).toBeTruthy();
    fireEvent.click(ui.getByRole("checkbox", { name: "Erase background" }));
    fireEvent.change(width, { target: { value: "" } });
    fireEvent.blur(width);
    expect(width).toHaveProperty("value", "");
    expect(ui.queryByRole("radio", { name: "Justify" })).toBeNull();
    const score = JSON.parse(screen.getByTestId("score-snapshot").textContent!) as Score;
    expect(score.parts[0].measures[0].expressions![0].frame).toEqual({ eraseBackground: true });
    expect(screen.getByRole("textbox", { name: "Text" }).getAttribute("aria-multiline")).toBe("true");
  });
});

function StaffConfigHarness() {
  const { loadScore } = useDocumentActions();
  const { score, mnxJson } = useDocument();
  const { selectMeasure } = useSelectionActions();

  useEffect(() => {
    const initial = buildScore();
    initial.parts[0]!.id = "keyboard.piano";
    loadScore(initial, "staff-config.mnx");
    selectMeasure(0, 1, 0, 1);
  }, [loadScore, selectMeasure]);

  return (
    <>
      <NotationInspector />
      <output data-testid="score-snapshot">{JSON.stringify(score)}</output>
      <output data-testid="mnx-snapshot">{mnxJson}</output>
    </>
  );
}

function TimeSignatureHarness() {
  const { loadScore } = useDocumentActions();
  const { score, mnxJson } = useDocument();
  const { selectElement } = useSelectionActions();

  useEffect(() => {
    const initial = buildScore();
    initial.global.measures[0]!.time = { count: 4, unit: 4 };
    loadScore(initial, "time-signature.mnx");
    selectElement("m0/time");
  }, [loadScore, selectElement]);

  return (
    <>
      <NotationInspector />
      <output data-testid="score-snapshot">{JSON.stringify(score)}</output>
      <output data-testid="mnx-snapshot">{mnxJson}</output>
    </>
  );
}

function ClefHarness() {
  const { loadScore } = useDocumentActions();
  const { score, mnxJson } = useDocument();
  const { selectElement } = useSelectionActions();

  useEffect(() => {
    const initial = buildScore();
    initial.parts[0]!.measures[0]!.clefs = [{ clef: { sign: "G", staffPosition: -2 } }];
    loadScore(initial, "clef.mnx");
    selectElement("p0/m0/clef");
  }, [loadScore, selectElement]);

  return (
    <>
      <NotationInspector />
      <output data-testid="score-snapshot">{JSON.stringify(score)}</output>
      <output data-testid="mnx-snapshot">{mnxJson}</output>
    </>
  );
}

function MidMeasureClefHarness() {
  const { loadScore } = useDocumentActions();
  const { score, mnxJson } = useDocument();
  const { selectElement } = useSelectionActions();

  useEffect(() => {
    const initial = buildScore();
    initial.parts[0]!.measures[0]!.clefs = [
      { clef: { sign: "G", staffPosition: -2 } },
      { clef: { sign: "F", staffPosition: 2 }, position: { fraction: [1, 2] } },
    ];
    loadScore(initial, "mid-measure-clef.mnx");
    selectElement("p0/m0/clef1");
  }, [loadScore, selectElement]);

  return (
    <>
      <NotationInspector />
      <output data-testid="score-snapshot">{JSON.stringify(score)}</output>
      <output data-testid="mnx-snapshot">{mnxJson}</output>
    </>
  );
}

function MeasureSelectionHarness() {
  const { loadScore } = useDocumentActions();
  const { score } = useDocument();
  const { selectMeasure } = useSelectionActions();

  useEffect(() => {
    loadScore(buildScore(), "measure-selection.mnx");
    selectMeasure(0, 0, 0);
  }, [loadScore, selectMeasure]);

  return (
    <>
      <NotationInspector />
      <output data-testid="score-snapshot">{JSON.stringify(score)}</output>
    </>
  );
}

function BeamHarness({ selectionKind }: { selectionKind: "single" | "range" | "multi" }) {
  const { loadScore } = useDocumentActions();
  const { score } = useDocument();
  const { selectElement, selectRange, toggleSelection } = useSelectionActions();

  useEffect(() => {
    const initial = buildScore();
    for (const item of initial.parts[0]!.measures[0]!.sequences[0]!.content) {
      if (item.type === "event") item.duration = { base: "16th" };
    }
    loadScore(initial, "beams.mnx");
    if (selectionKind === "single") selectElement("p0/m0/s0/ev1");
    else if (selectionKind === "range") selectRange("p0/m0/s0/ev1", "p0/m0/s0/ev2");
    else {
      selectElement("p0/m0/s0/ev1");
      toggleSelection("p0/m0/s0/ev2");
    }
  }, [loadScore, selectElement, selectRange, selectionKind, toggleSelection]);

  return (
    <>
      <NotationInspector />
      <output data-testid="score-snapshot">{JSON.stringify(score)}</output>
    </>
  );
}

function currentScore(): Score {
  return JSON.parse(screen.getByTestId("score-snapshot").textContent ?? "null") as Score;
}

function currentMnx(): Record<string, unknown> {
  return JSON.parse(screen.getByTestId("mnx-snapshot").textContent ?? "null") as Record<string, unknown>;
}

function buildHistoryScore(withPageFrames: boolean): Score {
  const score = buildScore();
  if (withPageFrames) score.scores = [{ name: "Full" }];
  return score;
}

function HistoryHarnessInner({
  elementId,
  withPageFrames,
  initialScore,
}: {
  elementId: string;
  withPageFrames: boolean;
  initialScore?: Score;
}) {
  const { loadScore } = useDocumentActions();
  const { score } = useDocument();
  const store = useDocumentStoreApi();
  const { selectElement } = useSelectionActions();
  const pushState = useHistoryStore((state) => state.pushState);
  const undo = useHistoryStore((state) => state.undo);
  const redo = useHistoryStore((state) => state.redo);
  const canUndo = useHistoryStore((state) => state.canUndo);
  const canRedo = useHistoryStore((state) => state.canRedo);
  useMnxChangeReporter({ store, pushState });

  useEffect(() => {
    loadScore(initialScore ? structuredClone(initialScore) : buildHistoryScore(withPageFrames), "history.mnx");
    selectElement(elementId);
  }, [elementId, initialScore, loadScore, selectElement, withPageFrames]);

  return (
    <>
      <NotationInspector />
      <output data-testid="score-snapshot">{JSON.stringify(score)}</output>
      <Button disabled={!canUndo} onClick={undo} label="Undo inspector edit" />
      <Button disabled={!canRedo} onClick={redo} label="Redo inspector edit" />
    </>
  );
}

function HistoryHarness({
  elementId = "p0/m0/s0/ev1/breath",
  withPageFrames = false,
  initialScore,
}: {
  elementId?: string;
  withPageFrames?: boolean;
  initialScore?: Score;
}) {
  const initialMnx = JSON.stringify(serializeMnx(initialScore ?? buildHistoryScore(withPageFrames)));
  const store = useDocumentStoreApi();
  return (
    <HistoryProvider
      initialMnxJson={initialMnx}
      onRestore={(mnxJson) => store.getState().loadScore(parseMnx(JSON.parse(mnxJson)), "history.mnx", mnxJson)}
    >
      <HistoryHarnessInner elementId={elementId} withPageFrames={withPageFrames} initialScore={initialScore} />
    </HistoryProvider>
  );
}

function buildGraceSlurScore(): Score {
  return {
    mnx: { version: 1 },
    global: { measures: [{}] },
    parts: [
      {
        name: "Piano",
        measures: [
          {
            sequences: [
              {
                content: [
                  {
                    type: "grace",
                    content: [
                      {
                        type: "event",
                        id: "g1",
                        duration: { base: "eighth" },
                        notes: [{ id: "gn1", pitch: { step: "D", octave: 5 } }],
                        slurs: [{ target: "ev1", lineType: "solid" }],
                      },
                    ],
                  },
                  {
                    type: "event",
                    id: "ev1",
                    duration: { base: "quarter" },
                    notes: [{ id: "n1", pitch: { step: "C", octave: 5 } }],
                  },
                ],
              },
            ],
          },
        ],
      },
    ],
  } as Score;
}

function GraceSlurHarness({ elementId }: { elementId?: string }) {
  const { loadScore } = useDocumentActions();
  const { selectElement } = useSelectionActions();

  useEffect(() => {
    loadScore(buildGraceSlurScore(), "grace.mnx");
    if (elementId) {
      selectElement(elementId);
    }
  }, [loadScore, selectElement, elementId]);

  return <NotationInspector />;
}

describe("NotationInspector", () => {
  afterEach(() => {
    cleanup();
    resetSelectionStore();
  });

  it("renders an empty state when nothing is selected", async () => {
    render(withProviders(<Harness />));

    expect(await screen.findByTestId("notation-inspector")).toBeTruthy();
    expect(screen.getByText("No current selection")).toBeTruthy();
    expect(screen.getByText(/Select a note, marking, barline/)).toBeTruthy();
  });

  it("sets and clears a measure-number override from a selected measure", async () => {
    const user = userEvent.setup();
    render(withProviders(<MeasureSelectionHarness />));

    const input = await screen.findByRole("spinbutton", { name: "Measure 1 number override" });
    await user.type(input, "12");
    await user.click(screen.getByRole("button", { name: "Apply" }));
    await waitFor(() => expect(currentScore().global.measures[0]!.number).toBe(12));

    await user.click(screen.getByRole("button", { name: "Clear override" }));
    await waitFor(() => expect(currentScore().global.measures[0]!.number).toBeUndefined());
  });

  it("validates measure-number overrides from a selected barline", async () => {
    const user = userEvent.setup();
    render(withProviders(<Harness elementId="m0/barline" />));

    const input = await screen.findByRole("spinbutton", { name: "Measure 1 number override" });
    await user.type(input, "0");
    await user.click(screen.getByRole("button", { name: "Apply" }));

    expect(await screen.findByText("Measure number must be at least 1.")).toBeTruthy();
    expect(currentScore().global.measures[0]!.number).toBeUndefined();
  });

  it.each([
    ["Heavy-light", "heavyLight"],
    ["Heavy-heavy", "heavyHeavy"],
    ["No barline", "noBarline"],
  ] as const)("edits the selected barline to %s", async (label, type) => {
    const user = userEvent.setup();
    render(withProviders(<Harness elementId="m0/barline" />));

    await user.click(await screen.findByRole("radio", { name: label }));

    await waitFor(() => expect(currentScore().global.measures[0]!.barline?.type).toBe(type));
  });

  it("toggles the hide flag on a selected clef", async () => {
    const user = userEvent.setup();
    render(withProviders(<ClefHarness />));

    const checkbox = await screen.findByRole("checkbox", { name: "Hide clef" });
    expect((checkbox as HTMLInputElement).checked).toBe(false);

    await user.click(checkbox);
    await waitFor(() => expect(currentScore().parts[0]!.measures[0]!.clefs?.[0]!.clef.hide).toBe(true));

    await user.click(checkbox);
    await waitFor(() => expect(currentScore().parts[0]!.measures[0]!.clefs?.[0]!.clef.hide).toBeUndefined());
  });

  it("toggles only the selected mid-measure clef change", async () => {
    const user = userEvent.setup();
    render(withProviders(<MidMeasureClefHarness />));

    const checkbox = await screen.findByRole("checkbox", { name: "Hide clef" });
    await user.click(checkbox);

    await waitFor(() =>
      expect(currentScore().parts[0]!.measures[0]!.clefs).toEqual([
        { clef: { sign: "G", staffPosition: -2 } },
        { clef: { sign: "F", staffPosition: 2, hide: true }, position: { fraction: [1, 2] } },
      ]),
    );
  });

  it("edits the direction and placement of a selected bow mark", async () => {
    const user = userEvent.setup();
    render(withProviders(<Harness elementId="p0/m0/s0/ev1/art-bowDirection" />));

    expect(await screen.findByText("Bow Direction")).toBeTruthy();
    const direction = screen.getByRole("combobox", { name: "Bow direction" });
    await user.click(direction);
    await user.click(await screen.findByRole("option", { name: "Up-bow" }));

    const placement = screen.getByRole("combobox", { name: "Bow direction placement" });
    await user.click(placement);
    await user.click(await screen.findByRole("option", { name: "Below" }));

    await waitFor(() =>
      expect(currentScore().parts[0]!.measures[0]!.sequences[0]!.content[0]).toMatchObject({
        markings: { bowDirection: { direction: "up", placement: "below" } },
      }),
    );
    expect(currentMnx()).toBeTruthy();
  });

  it("edits symbolic meter display and removes the selected time signature", async () => {
    const user = userEvent.setup();
    render(withProviders(<TimeSignatureHarness />));

    const display = await screen.findByRole("combobox", { name: "Time signature display" });
    await user.click(display);
    expect((await screen.findByRole("option", { name: "Cut time" })).hasAttribute("data-disabled")).toBe(true);
    await user.click(await screen.findByRole("option", { name: "Open meter" }));
    await waitFor(() => expect(currentScore().global.measures[0]!.time?.display).toBe("senzaMisura"));
    expect(currentMnx().global).toMatchObject({
      measures: [{ time: { count: 4, unit: 4 }, _x: { viritura: { senzaMisura: true } } }],
    });

    await user.click(display);
    await user.click(await screen.findByRole("option", { name: "Note-value denominator" }));
    await waitFor(() => expect(currentScore().global.measures[0]!.time?.display).toBe("note"));
    expect(currentMnx().global).toMatchObject({
      measures: [{ time: { count: 4, unit: 4, _x: { viritura: { display: "note" } } } }],
    });

    await user.click(screen.getByRole("button", { name: "Remove time signature" }));
    await waitFor(() => expect(currentScore().global.measures[0]!.time).toBeUndefined());
  });

  it("records measure-number overrides in undo and redo history", async () => {
    const user = userEvent.setup();
    render(withProviders(<HistoryHarness elementId="m0/barline" />));

    await user.type(await screen.findByRole("spinbutton", { name: "Measure 1 number override" }), "8");
    await user.click(screen.getByRole("button", { name: "Apply" }));
    await waitFor(() => expect(currentScore().global.measures[0]!.number).toBe(8));

    const undo = screen.getByRole("button", { name: "Undo inspector edit" });
    await waitFor(() => expect(undo.hasAttribute("disabled")).toBe(false));
    await user.click(undo);
    await waitFor(() => expect(currentScore().global.measures[0]!.number).toBeUndefined());

    const redo = screen.getByRole("button", { name: "Redo inspector edit" });
    await waitFor(() => expect(redo.hasAttribute("disabled")).toBe(false));
    await user.click(redo);
    await waitFor(() => expect(currentScore().global.measures[0]!.number).toBe(8));
  });

  it.each(["range", "multi"] as const)("shows beam controls for a %s-event selection and joins it", async (kind) => {
    const user = userEvent.setup();
    render(withProviders(<BeamHarness selectionKind={kind} />));

    expect(await screen.findByText("Beam")).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Join selected notes" }));
    await waitFor(() => {
      expect(currentScore().parts[0]!.measures[0]!.beams).toEqual([{ events: ["ev1", "ev2"] }]);
    });
  });

  it("shows and edits a selected event's secondary beamlet direction", async () => {
    const user = userEvent.setup();
    render(withProviders(<BeamHarness selectionKind="single" />));

    await user.click(await screen.findByRole("combobox", { name: "Beam level" }));
    await user.click(await screen.findByRole("option", { name: "Secondary (2)" }));
    expect(screen.getByText("Current: Full beam")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Full beam" }).hasAttribute("disabled")).toBe(true);
    await user.click(screen.getByRole("button", { name: "Forward" }));

    await waitFor(() => {
      expect(currentScore().parts[0]!.measures[0]!.beams).toEqual([
        {
          events: ["ev1", "ev2", "ev3"],
          beams: [{ events: ["ev1"], direction: "right" }, { events: ["ev2", "ev3"] }],
        },
      ]);
    });
    expect(screen.getByText("Current: Forward")).toBeTruthy();
  });

  it("edits a selected lyric syllable without changing its note", async () => {
    const user = userEvent.setup();
    const lyricId = lyricElementId("p0/m0/s0/ev1", "verse-a");
    render(withProviders(<Harness elementId={lyricId} />));

    const text = await screen.findByRole("textbox", { name: "Lyric syllable text" });
    expect(screen.queryByRole("group", { name: "Tie advanced" })).toBeNull();
    expect(screen.queryByRole("group", { name: "Layout Overrides" })).toBeNull();
    await user.clear(text);
    await user.type(text, "Singing");
    expect(
      (
        currentScore().parts[0]!.measures[0]!.sequences[0]!.content[0] as {
          lyrics?: { lines?: Record<string, { text: string }> };
        }
      ).lyrics?.lines?.["verse-a"]?.text,
    ).toBe("Sing");
    await user.tab();

    await user.click(screen.getByRole("combobox", { name: "Lyric syllable position" }));
    await user.click(await screen.findByRole("option", { name: "Start of word" }));
    await user.click(screen.getByRole("combobox", { name: "Lyric line" }));
    await user.click(await screen.findByRole("option", { name: "Translation" }));

    await waitFor(() => {
      const event = currentScore().parts[0]!.measures[0]!.sequences[0]!.content[0];
      expect(event?.type).toBe("event");
      if (event?.type !== "event") return;
      expect(event.notes).toHaveLength(2);
      expect(event.lyrics?.lines?.translation).toEqual({ text: "Singing", type: "start" });
      expect(event.lyrics?.lines?.["verse-a"]).toBeUndefined();
    });
  });

  it("shows color only for a selected MNX-colorable object", async () => {
    render(withProviders(<Harness elementId="p0/m0/s0/ev1" />));

    await screen.findByText(/Selected: event/);
    expect(screen.queryByText("Color")).toBeNull();
  });

  it("applies and resets color directly on the selected key signature", async () => {
    render(withProviders(<Harness elementId="p0/m0/key" />));

    const picker = (await screen.findByLabelText("Choose color for selected key signature")) as HTMLInputElement;
    expect(screen.getByText("Applies to the selected key signature.")).toBeTruthy();
    expect(screen.queryByText("Target")).toBeNull();

    fireEvent.change(picker, { target: { value: "#ff0000" } });
    fireEvent.change(picker, { target: { value: "#3366ff" } });
    expect(picker.value).toBe("#3366ff");
    expect(currentScore().global.measures[0]!.key?.color).toBeUndefined();
    await waitFor(() => expect(currentScore().global.measures[0]!.key?.color).toBe("#3366ff"));

    fireEvent.click(screen.getByRole("button", { name: "Reset to default" }));
    await waitFor(() => expect(currentScore().global.measures[0]!.key?.color).toBeUndefined());
  });

  it("edits the selected staff's line count from a measure selection", async () => {
    render(withProviders(<StaffConfigHarness />));

    const input = (await screen.findByRole("spinbutton", { name: "Number of staff lines" })) as HTMLInputElement;
    expect(input.value).toBe("5");
    expect(screen.getByText(/Score default: 5 lines/)).toBeTruthy();
    fireEvent.change(input, { target: { value: "1" } });
    fireEvent.blur(input);

    await waitFor(() =>
      expect(currentScore().parts[0]!.measures[0]!.staffConfigs).toEqual([{ config: { lines: 1 }, staff: 2 }]),
    );
    expect(screen.getByText(/Explicit change: 1 line/)).toBeTruthy();
    const serializedPart = (currentMnx()["parts"] as Array<{ measures: Array<Record<string, unknown>> }>)[0]!;
    expect(serializedPart.measures[0]!["staffConfigs"]).toEqual([{ config: { lines: 1 }, staff: 2 }]);
  });

  it("updates accidental display properties from the notation panel", async () => {
    const user = userEvent.setup();
    render(withProviders(<Harness elementId="p0/m0/s0/ev1/n0" />));

    const visibility = await screen.findByTestId("notation-accidental-display-mode");
    const enclosure = screen.getByTestId("notation-accidental-enclosure");

    expect(within(visibility).getByRole("radio", { name: "Auto" }).getAttribute("aria-checked")).toBe("true");
    expect(within(enclosure).getByRole("radio", { name: "Bare" }).textContent).toBe(String.fromCodePoint(0xe261));
    await user.click(within(visibility).getByRole("radio", { name: "Show" }));
    await waitFor(() => {
      expect(currentScore().parts[0]!.measures[0]!.sequences[0]!.content[0]!.notes![0]!.accidentalDisplay).toEqual({
        show: true,
        force: true,
      });
    });

    await user.click(within(enclosure).getByRole("radio", { name: "Parentheses" }));
    await waitFor(() => {
      expect(
        currentScore().parts[0]!.measures[0]!.sequences[0]!.content[0]!.notes![0]!.accidentalDisplay?.enclosure,
      ).toEqual({ symbol: "parentheses" });
    });

    await user.click(within(visibility).getByRole("radio", { name: "Hide" }));
    await waitFor(() => {
      expect(currentScore().parts[0]!.measures[0]!.sequences[0]!.content[0]!.notes![0]!.accidentalDisplay).toEqual({
        show: false,
        force: true,
      });
    });

    await user.click(within(visibility).getByRole("radio", { name: "Auto" }));
    await waitFor(() => {
      expect(
        currentScore().parts[0]!.measures[0]!.sequences[0]!.content[0]!.notes![0]!.accidentalDisplay,
      ).toBeUndefined();
    });
  });

  it("updates the rendered notehead override from the notation panel", async () => {
    const user = userEvent.setup();
    render(withProviders(<Harness elementId="p0/m0/s0/ev1/n0" />));

    const noteheadPicker = await screen.findByRole("radiogroup", { name: "Notehead shape" });
    await user.click(within(noteheadPicker).getByRole("radio", { name: "Diamond" }));

    await waitFor(() => {
      const event = currentScore().parts[0]!.measures[0]!.sequences[0]!.content[0];
      expect(event?.type === "event" ? event.notes?.map((note) => note.notehead) : []).toEqual([
        { shape: "diamond" },
        { shape: "diamond" },
      ]);
    });
  });

  it("switches slash notes between written rhythm and free comping and persists the mode", async () => {
    const user = userEvent.setup();
    render(withProviders(<Harness elementId="p0/m0/s0/ev1/n0" />));
    const palette = await screen.findByRole("radiogroup", { name: "Notehead shape" });
    await user.click(within(palette).getByRole("radio", { name: "Slash" }));
    const control = await screen.findByRole("radiogroup", { name: "Slash notation" });
    await user.click(within(control).getByRole("radio", { name: "Free comping" }));
    const score = currentScore();
    const event = score.parts[0]!.measures[0]!.sequences[0]!.content[0]!;
    if (event.type !== "event") throw new Error("Expected event");
    expect(event.notes?.map((note) => note.notehead?._x?.viritura?.slashNotation)).toEqual(["free", "free"]);
    const reopened = parseMnx(serializeMnx(score));
    expect(reopened.parts[0]!.measures[0]!.sequences[0]!.content[0]).toMatchObject({
      notes: event.notes?.map((note) => ({ pitch: note.pitch, notehead: note.notehead })),
    });
    await user.click(within(control).getByRole("radio", { name: "Written rhythm" }));
    const rhythmic = currentScore().parts[0]!.measures[0]!.sequences[0]!.content[0]!;
    if (rhythmic.type !== "event") throw new Error("Expected event");
    expect(rhythmic.notes?.map((note) => note.notehead?._x?.viritura?.slashNotation)).toEqual(["rhythm", "rhythm"]);
  });

  it("supports roving keyboard navigation in text and glyph pickers", async () => {
    const user = userEvent.setup();
    render(withProviders(<Harness elementId="p0/m0/s0/ev1/n0" />));

    const visibility = await screen.findByTestId("notation-accidental-display-mode");
    const auto = within(visibility).getByRole("radio", { name: "Auto" });
    const show = within(visibility).getByRole("radio", { name: "Show" });
    const hide = within(visibility).getByRole("radio", { name: "Hide" });
    expect(auto.tabIndex).toBe(0);
    expect(show.tabIndex).toBe(-1);

    auto.focus();
    await user.keyboard("{ArrowLeft}");
    await waitFor(() => {
      expect(document.activeElement).toBe(hide);
      expect(hide.getAttribute("aria-checked")).toBe("true");
      expect(hide.tabIndex).toBe(0);
    });

    await user.keyboard("{Home}");
    await waitFor(() => expect(document.activeElement).toBe(auto));
    await user.keyboard("{End}");
    await waitFor(() => expect(document.activeElement).toBe(hide));

    const enclosure = screen.getByTestId("notation-accidental-enclosure");
    const bare = within(enclosure).getByRole("radio", { name: "Bare" });
    const parentheses = within(enclosure).getByRole("radio", { name: "Parentheses" });
    bare.focus();
    await user.keyboard("{ArrowRight}");
    await waitFor(() => {
      expect(document.activeElement).toBe(parentheses);
      expect(parentheses.getAttribute("aria-checked")).toBe("true");
    });
  });

  it("edits a selected measure repeat's number display and counter", async () => {
    render(withProviders(<Harness elementId="p0/m0/measurerepeat" />));

    expect(await screen.findByText("Measure Repeat")).toBeTruthy();
    const auto = screen.getByRole("radio", { name: "Auto" });
    const hide = screen.getByRole("radio", { name: "Hide" });
    expect(auto.getAttribute("aria-checked")).toBe("true");

    fireEvent.click(hide);
    await waitFor(() => expect(hide.getAttribute("aria-checked")).toBe("true"));

    const counter = screen.getByRole("checkbox", { name: "Show iteration counter" }) as HTMLInputElement;
    fireEvent.click(counter);
    await waitFor(() => expect(counter.checked).toBe(true));
    expect(screen.getByRole("spinbutton", { name: "Counter" })).toBeTruthy();
  });

  it.each([
    ["p0/m0/s0/ev1/breath", "Breath Mark", "Breath symbol", "Tick"],
    ["p0/m0/s0/ev1/fing0", "Fingering", "Fingering value", "3"],
    ["p0/m0/s0/ev1/ornament", "Ornament", "Ornament variant 1", "Mordent"],
    ["p0/m0/s0/ev1/arp", "Arpeggio", "Arpeggio variant", "Arrow down"],
    ["p0/m0/pedal0", "Pedal", "Pedal type", "Sostenuto"],
  ])("selects and edits %s", async (elementId, section, control, option) => {
    const user = userEvent.setup();
    render(withProviders(<Harness elementId={elementId} />));

    expect(await screen.findByText(section)).toBeTruthy();
    const select = screen.getByRole("combobox", { name: control });
    await user.click(select);
    await user.click(await screen.findByRole("option", { name: option }));

    await waitFor(() => expect(select.textContent).toContain(option));
    const score = currentScore();
    const event = score.parts[0]!.measures[0]!.sequences[0]!.content[0]!;
    if (event.type !== "event") throw new Error("Expected event");
    if (section === "Breath Mark") expect(event.markings?.breath?.symbol).toBe("tick");
    if (section === "Fingering") expect(event.markings?.fingerings?.[0]?.finger).toBe(3);
    if (section === "Ornament") expect(event.markings?.ornaments?.[0]).toBe("mordent");
    if (section === "Arpeggio") {
      expect(score.parts[0]!.measures[0]!.arpeggios?.[0]).toMatchObject({ direction: "down", arrow: true });
    }
    if (section === "Pedal") expect(score.parts[0]!.measures[0]!.pedals?.[0]?.type).toBe("sostenuto");
    expect(currentMnx()).toBeTruthy();
  });

  it("edits pedal scope and span properties", async () => {
    const user = userEvent.setup();
    render(withProviders(<Harness elementId="p0/m0/pedal0" />));

    const style = await screen.findByRole("combobox", { name: "Pedal line style" });
    await user.click(style);
    await user.click(await screen.findByRole("option", { name: "Bracket" }));

    const start = screen.getByRole("spinbutton", { name: "Pedal start numerator" }) as HTMLInputElement;
    fireEvent.change(start, { target: { value: "1" } });

    const endMeasure = screen.getByLabelText("End measure ID") as HTMLInputElement;
    fireEvent.change(endMeasure, { target: { value: "m2" } });

    const staff = (await screen.findByRole("spinbutton", { name: "Pedal staff" })) as HTMLInputElement;
    fireEvent.change(staff, { target: { value: "2" } });
    await waitFor(() => expect(staff.value).toBe("2"));

    const end = screen.getByRole("spinbutton", { name: "Pedal end numerator" }) as HTMLInputElement;
    fireEvent.change(end, { target: { value: "3" } });
    await waitFor(() => expect(end.value).toBe("3"));

    const voice = screen.getByLabelText("Voice") as HTMLInputElement;
    fireEvent.change(voice, { target: { value: "v2" } });
    await waitFor(() => expect(voice.value).toBe("v2"));

    expect(currentScore().parts[0]!.measures[0]!.pedals?.[0]).toEqual({
      type: "sustain",
      style: "bracket",
      position: { fraction: [1, 1] },
      end: { measure: "m2", position: { fraction: [3, 2] } },
      staff: 2,
      voice: "v2",
    });
    const rawPart = currentMnx().parts as Array<{ measures: Array<{ _x?: { viritura?: { pedals?: unknown[] } } }> }>;
    expect(rawPart[0]!.measures[0]!._x?.viritura?.pedals).toHaveLength(1);
    expect(parseMnx(currentMnx()).parts[0]!.measures[0]!.pedals?.[0]).toEqual(
      currentScore().parts[0]!.measures[0]!.pedals?.[0],
    );
  });

  it("edits breath placement and arpeggio position/span", async () => {
    const user = userEvent.setup();
    const { unmount } = render(withProviders(<Harness elementId="p0/m0/s0/ev1/breath" />));

    const placement = await screen.findByRole("combobox", { name: "Breath placement" });
    await user.click(placement);
    await user.click(await screen.findByRole("option", { name: "Below" }));
    await waitFor(() => expect(placement.textContent).toContain("Below"));
    expect(currentScore().parts[0]!.measures[0]!.sequences[0]!.content[0]).toMatchObject({
      markings: { breath: { placement: "below" } },
    });

    unmount();
    resetSelectionStore();

    render(withProviders(<Harness elementId="p0/m0/s0/ev1/arp" />));
    const numerator = (await screen.findByRole("spinbutton", {
      name: "Arpeggio position numerator",
    })) as HTMLInputElement;
    fireEvent.change(numerator, { target: { value: "1" } });
    await waitFor(() => expect(numerator.value).toBe("1"));
    fireEvent.change(numerator, { target: { value: "-1" } });
    await waitFor(() => expect(currentScore().parts[0]!.measures[0]!.arpeggios?.[0]?.position.fraction[0]).toBe(1));

    const spanEnd = screen.getByLabelText("Span end note ID") as HTMLInputElement;
    fireEvent.change(spanEnd, { target: { value: "n1" } });
    await waitFor(() =>
      expect(currentScore().parts[0]!.measures[0]!.arpeggios?.[0]).toMatchObject({
        position: { fraction: [1, 1] },
        span: { start: "n1", end: "n1" },
      }),
    );
  });

  it("records inspector mutations in undo and redo history", async () => {
    const user = userEvent.setup();
    render(
      <TooltipPrimitives.Provider delayDuration={0}>
        <DocumentProvider>
          <HistoryHarness />
        </DocumentProvider>
      </TooltipPrimitives.Provider>,
    );

    const symbol = await screen.findByRole("combobox", { name: "Breath symbol" });
    await user.click(symbol);
    await user.click(await screen.findByRole("option", { name: "Tick" }));
    const undo = screen.getByRole("button", { name: "Undo inspector edit" });
    await waitFor(() => expect(undo.hasAttribute("disabled")).toBe(false));

    await user.click(undo);
    await waitFor(() => expect(symbol.textContent).toContain("Comma"));
    const redo = screen.getByRole("button", { name: "Redo inspector edit" });
    await waitFor(() => expect(redo.hasAttribute("disabled")).toBe(false));

    await user.click(redo);
    await waitFor(() => expect(symbol.textContent).toContain("Tick"));
  });

  it("records a lyric text edit as one committed undoable change", async () => {
    const user = userEvent.setup();
    render(
      <TooltipPrimitives.Provider delayDuration={0}>
        <DocumentProvider>
          <HistoryHarness elementId={lyricElementId("p0/m0/s0/ev1", "verse-a")} />
        </DocumentProvider>
      </TooltipPrimitives.Provider>,
    );

    const text = await screen.findByRole("textbox", { name: "Lyric syllable text" });
    await user.clear(text);
    await user.type(text, "Song");
    expect(
      (
        currentScore().parts[0]!.measures[0]!.sequences[0]!.content[0] as {
          lyrics?: { lines?: Record<string, { text: string }> };
        }
      ).lyrics?.lines?.["verse-a"]?.text,
    ).toBe("Sing");

    await user.tab();
    const undo = screen.getByRole("button", { name: "Undo inspector edit" });
    await waitFor(() => expect(undo.hasAttribute("disabled")).toBe(false));
    await user.click(undo);
    await waitFor(() =>
      expect(
        (
          currentScore().parts[0]!.measures[0]!.sequences[0]!.content[0] as {
            lyrics?: { lines?: Record<string, { text: string }> };
          }
        ).lyrics?.lines?.["verse-a"]?.text,
      ).toBe("Sing"),
    );
  });

  it("edits every meaningful property of a selected ottava and explains span adjustment", async () => {
    render(withProviders(<Harness elementId="p0/m0/ottava0" />));

    expect(await screen.findByText("Ottava")).toBeTruthy();
    expect(screen.getByText("Drag either endpoint handle in the score to adjust the span.")).toBeTruthy();
    expect(screen.getByText("0/1 → m1 @ 1/2")).toBeTruthy();

    fireEvent.click(screen.getByRole("combobox", { name: "Ottava displacement" }));
    fireEvent.click(await screen.findByRole("option", { name: "22mb (down 3 octaves)" }));
    await waitFor(() =>
      expect(screen.getByRole("combobox", { name: "Ottava displacement" }).textContent).toContain("22mb"),
    );

    fireEvent.click(screen.getByRole("combobox", { name: "Ottava placement" }));
    fireEvent.click(await screen.findByRole("option", { name: "Below" }));
    await waitFor(() =>
      expect(screen.getByRole("combobox", { name: "Ottava placement" }).textContent).toContain("Below"),
    );

    fireEvent.click(screen.getByRole("combobox", { name: "Ottava staff" }));
    fireEvent.click(await screen.findByRole("option", { name: "Staff 2" }));
    await waitFor(() =>
      expect(screen.getByRole("combobox", { name: "Ottava staff" }).textContent).toContain("Staff 2"),
    );

    fireEvent.click(screen.getByRole("combobox", { name: "Ottava voice" }));
    fireEvent.click(await screen.findByRole("option", { name: "upper" }));
    await waitFor(() => expect(screen.getByRole("combobox", { name: "Ottava voice" }).textContent).toContain("upper"));
  });

  it("keeps tempo text responsive while deferring the expensive score update", () => {
    const onTextChange = vi.fn();
    render(
      <TempoSection
        tempo={{ bpm: 120, value: { base: "quarter" }, text: [] }}
        onBpmChange={vi.fn()}
        onValueBaseChange={vi.fn()}
        onDotsChange={vi.fn()}
        onTextChange={onTextChange}
        onSwingChange={vi.fn()}
        onShowTextChange={vi.fn()}
        onShowMetronomeChange={vi.fn()}
      />,
    );

    const input = screen.getByRole("textbox", { name: "Printed text" }) as HTMLDivElement;
    for (const value of ["A", "Al", "All", "Alle", "Alleg", "Allegro", "Allegro con brio"]) {
      input.textContent = value;
      fireEvent.input(input);
    }

    expect(input.textContent).toBe("Allegro con brio");
    expect(onTextChange).not.toHaveBeenCalled();

    fireEvent.blur(input);
    expect(onTextChange).toHaveBeenCalledOnce();
    expect(onTextChange).toHaveBeenCalledWith([{ text: "Allegro con brio" }]);
  });

  it("allows BPM to be cleared while editing and commits the replacement value", () => {
    const onBpmChange = vi.fn();
    render(
      <TempoSection
        tempo={{ bpm: 120, value: { base: "quarter" } }}
        onBpmChange={onBpmChange}
        onSwingChange={vi.fn()}
        onValueBaseChange={vi.fn()}
        onDotsChange={vi.fn()}
        onTextChange={vi.fn()}
        onShowTextChange={vi.fn()}
        onShowMetronomeChange={vi.fn()}
      />,
    );

    const input = screen.getByRole("spinbutton", { name: "BPM" }) as HTMLInputElement;
    fireEvent.change(input, { target: { value: "" } });
    expect(input.value).toBe("");
    expect(onBpmChange).not.toHaveBeenCalled();

    fireEvent.change(input, { target: { value: "96" } });
    expect(input.value).toBe("96");
    fireEvent.blur(input);

    expect(onBpmChange).toHaveBeenCalledOnce();
    expect(onBpmChange).toHaveBeenCalledWith(96);
  });

  it("commits a fractional BPM value", () => {
    const onBpmChange = vi.fn();
    render(
      <TempoSection
        tempo={{ bpm: 120, value: { base: "quarter" } }}
        onBpmChange={onBpmChange}
        onSwingChange={vi.fn()}
        onValueBaseChange={vi.fn()}
        onDotsChange={vi.fn()}
        onTextChange={vi.fn()}
        onShowTextChange={vi.fn()}
        onShowMetronomeChange={vi.fn()}
      />,
    );

    const input = screen.getByRole("spinbutton", { name: "BPM" }) as HTMLInputElement;
    fireEvent.change(input, { target: { value: "116.5" } });
    fireEvent.blur(input);

    expect(onBpmChange).toHaveBeenCalledOnce();
    expect(onBpmChange).toHaveBeenCalledWith(116.5);
  });

  it("restores the current BPM when an empty draft loses focus", () => {
    render(
      <TempoSection
        tempo={{ bpm: 120, value: { base: "quarter" } }}
        onBpmChange={vi.fn()}
        onSwingChange={vi.fn()}
        onValueBaseChange={vi.fn()}
        onDotsChange={vi.fn()}
        onTextChange={vi.fn()}
        onShowTextChange={vi.fn()}
        onShowMetronomeChange={vi.fn()}
      />,
    );

    const input = screen.getByRole("spinbutton", { name: "BPM" }) as HTMLInputElement;
    fireEvent.change(input, { target: { value: "" } });
    fireEvent.blur(input);

    expect(input.value).toBe("120");
  });

  it("edits advanced tie and slur properties", async () => {
    render(withProviders(<Harness elementId="p0/m0/s0/ev1" />));

    const tieSideInput = (await screen.findByTestId("notation-tie-side")) as HTMLInputElement;
    fireEvent.change(tieSideInput, { target: { value: "up" } });
    await waitFor(() => {
      expect((screen.getByTestId("notation-tie-side") as HTMLInputElement).value).toBe("up");
    });

    const slurLineTypeSelect = screen.getByTestId("notation-slur-line-type") as HTMLSelectElement;
    fireEvent.change(slurLineTypeSelect, { target: { value: "dashed" } });
    await waitFor(() => {
      expect((screen.getByTestId("notation-slur-line-type") as HTMLSelectElement).value).toBe("dashed");
    });
  });

  it("edits the selected drum-kit l.v. tie in the inspector", async () => {
    const initialScore = buildScore();
    const event = initialScore.parts[0]!.measures[0]!.sequences[0]!.content[0]!;
    if (event.type !== "event") throw new Error("Expected note event");
    event.kitNotes = [{ id: "crash/note", kitComponent: "crash", ties: [{ lv: true }] }];
    render(withProviders(<Harness elementId="tie/crash_note/lv" initialScore={initialScore} />));

    const side = await screen.findByTestId("notation-tie-side");
    fireEvent.change(side, { target: { value: "up" } });
    await waitFor(() => {
      const score = JSON.parse(screen.getByTestId("score-snapshot").textContent!) as Score;
      const updated = score.parts[0]!.measures[0]!.sequences[0]!.content[0]!;
      if (updated.type !== "event") throw new Error("Expected note event");
      expect(updated.kitNotes![0]!.ties).toEqual([{ lv: true, side: "up" }]);
      expect(updated.notes![0]!.ties).toEqual([{ target: "n2" }]);
    });
  });

  it("prefers an exact note ID for a selected tie when sanitized IDs collide", async () => {
    const initialScore = buildScore();
    const event = initialScore.parts[0]!.measures[0]!.sequences[0]!.content[0]!;
    if (event.type !== "event") throw new Error("Expected note event");
    event.kitNotes = [
      { id: "crash/note", kitComponent: "crash", ties: [{ lv: true }] },
      { id: "crash_note", kitComponent: "snare", ties: [{ lv: true }] },
    ];
    render(withProviders(<Harness elementId="tie/crash_note/lv" initialScore={initialScore} />));

    fireEvent.change(await screen.findByTestId("notation-tie-side"), { target: { value: "up" } });
    await waitFor(() => {
      const score = JSON.parse(screen.getByTestId("score-snapshot").textContent!) as Score;
      const updated = score.parts[0]!.measures[0]!.sequences[0]!.content[0]!;
      if (updated.type !== "event") throw new Error("Expected note event");
      expect(updated.kitNotes![0]!.ties).toEqual([{ lv: true }]);
      expect(updated.kitNotes![1]!.ties).toEqual([{ lv: true, side: "up" }]);
    });
  });

  it("uses a sanitized source ID when the exact-ID note has no selected tie", async () => {
    const initialScore = buildScore();
    const event = initialScore.parts[0]!.measures[0]!.sequences[0]!.content[0]!;
    if (event.type !== "event") throw new Error("Expected note event");
    event.kitNotes = [
      { id: "crash/note", kitComponent: "crash", ties: [{ lv: true }] },
      { id: "crash_note", kitComponent: "snare" },
    ];
    render(withProviders(<Harness elementId="tie/crash_note/lv" initialScore={initialScore} />));

    fireEvent.change(await screen.findByTestId("notation-tie-side"), { target: { value: "up" } });
    await waitFor(() => {
      const score = JSON.parse(screen.getByTestId("score-snapshot").textContent!) as Score;
      const updated = score.parts[0]!.measures[0]!.sequences[0]!.content[0]!;
      if (updated.type !== "event") throw new Error("Expected note event");
      expect(updated.kitNotes![0]!.ties).toEqual([{ lv: true, side: "up" }]);
      expect(updated.kitNotes![1]!.ties).toBeUndefined();
    });
  });

  it("edits layout override properties (stem direction)", async () => {
    const user = userEvent.setup();
    render(withProviders(<Harness elementId="p0/m0/s0/ev1" />));

    const stemPicker = await screen.findByTestId("notation-layout-stem");
    await user.click(within(stemPicker).getByRole("radio", { name: "Up" }));
    await waitFor(() => {
      expect(
        within(screen.getByTestId("notation-layout-stem"))
          .getByRole("radio", { name: "Up" })
          .getAttribute("aria-checked"),
      ).toBe("true");
    });
  });

  it("sets and clears the selected voice's direction hint", async () => {
    const user = userEvent.setup();
    render(withProviders(<Harness elementId="p0/m0/s0/ev1" />));

    const hintPicker = await screen.findByTestId("notation-layout-direction-hint");
    expect(screen.getByText(/Voice Direction · Up 1/)).toBeTruthy();
    await user.click(within(hintPicker).getByRole("radio", { name: "Down" }));
    await waitFor(() => {
      expect(currentScore().parts[0]!.measures[0]!.sequences[0]!.directionHint).toBe("lower");
    });
    await user.click(within(screen.getByTestId("notation-layout-direction-hint")).getByRole("radio", { name: "Auto" }));
    await waitFor(() => {
      expect(currentScore().parts[0]!.measures[0]!.sequences[0]!.directionHint).toBeUndefined();
    });
  });

  it("hides tuplet overrides for a non-tuplet selection", async () => {
    render(withProviders(<Harness elementId="p0/m0/s0/ev1" />));

    await screen.findByTestId("notation-layout-stem");
    expect(screen.queryByText("Tuplet Overrides")).toBeNull();
    expect(screen.queryByTestId("notation-layout-tuplet-placement")).toBeNull();
  });

  it("edits and clears valid MNX placement on the selected tuplet", async () => {
    const user = userEvent.setup();
    render(withProviders(<Harness elementId="p0/m0/s0/tuplet0" tuplet />));
    const picker = await screen.findByTestId("notation-layout-tuplet-placement");
    const getTuplet = () => currentScore().parts[0]!.measures[0]!.sequences[0]!.content[3]!;
    await user.click(picker);
    await user.click(screen.getByRole("option", { name: "Below" }));
    const below = getTuplet();
    expect(below.type === "tuplet" && below.placement).toBe("below");
    expect(below.type === "tuplet" && below.content.every((item) => item.type !== "event" || !item.stemDirection)).toBe(
      true,
    );
    const serialized = serializeMnx(currentScore());
    const roundtrip = parseMnx(serialized).parts[0]!.measures[0]!.sequences[0]!.content[3]!;
    expect(roundtrip.type === "tuplet" && roundtrip.placement).toBe("below");
    await user.click(screen.getByTestId("notation-layout-tuplet-placement"));
    await user.click(screen.getByRole("option", { name: "Above" }));
    const above = getTuplet();
    expect(above.type === "tuplet" && above.placement).toBe("above");
    await user.click(screen.getByTestId("notation-layout-tuplet-placement"));
    await user.click(screen.getByRole("option", { name: "Auto" }));
    const reset = getTuplet();
    expect(reset.type === "tuplet" && reset.placement).toBeUndefined();
  });

  it("explains the stem direction control and groups cross-staff after it", async () => {
    const user = userEvent.setup();
    render(withProviders(<Harness elementId="p0/m0/s0/ev1" />));

    const stemHelp = await screen.findByRole("button", { name: "About Stem Direction" });
    await user.hover(stemHelp);
    expect((await screen.findAllByText(/selected event's stem direction/)).length).toBeGreaterThan(0);

    const layoutControls = [screen.getByTestId("notation-layout-stem"), screen.getByTestId("notation-layout-staff")];
    expect(
      layoutControls[0]!.compareDocumentPosition(layoutControls[1]!) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(
      within(layoutControls[1]!)
        .getAllByRole("radio")
        .map((option) => option.textContent),
    ).toEqual(["Auto", "1", "2"]);
    await user.click(within(layoutControls[1]!).getByRole("radio", { name: "2" }));
    await waitFor(() => {
      const event = currentScore().parts[0]!.measures[0]!.sequences[0]!.content[0];
      expect(event?.type === "event" ? event.staff : undefined).toBe(2);
    });
  });

  it("hides cross-staff controls for single-staff instruments", async () => {
    render(withProviders(<Harness elementId="p0/m0/s0/ev1" staves={1} />));

    await screen.findByTestId("notation-layout-stem");
    expect(screen.queryByTestId("notation-layout-staff")).toBeNull();
  });

  it("edits the symbol, duration, and placement of a selected fermata", async () => {
    const user = userEvent.setup();
    render(withProviders(<Harness elementId="p0/m0/s0/ev1/fermata" />));

    const symbol = await screen.findByTestId("notation-fermata-symbol");
    await user.click(symbol);
    await user.click(await screen.findByRole("option", { name: "Curlew" }));
    await waitFor(() => expect(symbol.textContent).toContain("Curlew"));

    const duration = screen.getByTestId("notation-fermata-duration");
    await user.click(duration);
    await user.click(await screen.findByRole("option", { name: "Very long" }));
    await waitFor(() => expect(duration.textContent).toContain("Very long"));

    const placement = screen.getByTestId("notation-fermata-placement");
    await user.click(placement);
    await user.click(await screen.findByRole("option", { name: "Below" }));
    await waitFor(() => expect(placement.textContent).toContain("Below"));
  });

  it("edits a shared fermata's multiplier and click behavior", async () => {
    const initialScore = buildScore();
    initialScore.global.measures[0]!.fermatas = [{ id: "shared-hold", position: { fraction: [0, 1] } }];
    render(withProviders(<Harness elementId="m0/fermata/shared-hold" initialScore={initialScore} />));
    const multiplier = await screen.findByTestId("notation-fermata-multiplier");
    expect(screen.getByText("Applies to all staves.")).toBeTruthy();
    fireEvent.change(multiplier, { target: { value: "3" } });
    await waitFor(() => expect(currentScore().global.measures[0]!.fermatas![0]!.multiplier).toBe(3));
    fireEvent.change(multiplier, { target: { value: "0.5" } });
    expect(currentScore().global.measures[0]!.fermatas![0]!.multiplier).toBe(3);
    const user = userEvent.setup();
    await user.click(screen.getByTestId("notation-fermata-click"));
    await user.click(await screen.findByRole("option", { name: "Keep clicking" }));
    await waitFor(() => expect(currentScore().global.measures[0]!.fermatas![0]!.clickBehavior).toBe("keepClicking"));
    const leadIn = screen.getByTestId("notation-fermata-lead-in");
    fireEvent.change(leadIn, { target: { value: "3" } });
    await waitFor(() => expect(currentScore().global.measures[0]!.fermatas![0]!.leadInBeats).toBe(3));
    fireEvent.change(leadIn, { target: { value: "1.5" } });
    expect(currentScore().global.measures[0]!.fermatas![0]!.leadInBeats).toBe(3);
    fireEvent.change(leadIn, { target: { value: "0" } });
    await waitFor(() => expect(currentScore().global.measures[0]!.fermatas![0]!.leadInBeats).toBe(0));
    expect(screen.queryByTestId("notation-fermata-symbol")).toBeNull();
  });

  it("authors and resets a selected rest staff position", async () => {
    render(withProviders(<Harness elementId="p0/m0/s1/rest1" />));

    const automatic = await screen.findByRole("radio", { name: "Automatic" });
    expect(automatic.getAttribute("aria-checked")).toBe("true");

    fireEvent.click(screen.getByRole("radio", { name: "Explicit" }));
    const position = (await screen.findByRole("spinbutton", { name: "Staff position" })) as HTMLInputElement;
    expect(position.value).toBe("0");

    fireEvent.click(screen.getByRole("button", { name: "Move up" }));
    fireEvent.click(screen.getByRole("button", { name: "Move up" }));
    await waitFor(() =>
      expect((screen.getByRole("spinbutton", { name: "Staff position" }) as HTMLInputElement).value).toBe("2"),
    );

    fireEvent.click(screen.getByRole("button", { name: "Move down" }));
    await waitFor(() =>
      expect((screen.getByRole("spinbutton", { name: "Staff position" }) as HTMLInputElement).value).toBe("1"),
    );

    fireEvent.click(screen.getByRole("button", { name: "Reset" }));
    await waitFor(() => expect(screen.queryByRole("spinbutton", { name: "Staff position" })).toBeNull());
    expect(screen.getByRole("radio", { name: "Automatic" }).getAttribute("aria-checked")).toBe("true");
  });

  it("hides and unhides a selected rest through an accessible standard-space control", async () => {
    const user = userEvent.setup();
    const confirm = vi.fn(() => true);
    vi.stubGlobal("confirm", confirm);
    render(withProviders(<Harness elementId="p0/m0/s1/rest1" />));

    const hidden = (await screen.findByRole("checkbox", { name: "Hidden" })) as HTMLInputElement;
    expect(hidden.checked).toBe(false);
    await user.click(hidden);

    await waitFor(() => {
      expect(currentScore().parts[0]!.measures[0]!.sequences[1]!.content[0]).toEqual({
        type: "space",
        duration: [1, 1],
      });
      expect(
        (
          currentMnx() as {
            parts: { measures: { sequences: { content: unknown[] }[] }[] }[];
          }
        ).parts[0]!.measures[0]!.sequences[1]!.content[0],
      ).toEqual({ type: "space", duration: [1, 1] });
    });
    expect(confirm).not.toHaveBeenCalled();

    const shownHidden = (await screen.findByRole("checkbox", { name: "Hidden" })) as HTMLInputElement;
    expect(shownHidden.checked).toBe(true);
    await user.click(shownHidden);
    await waitFor(() => {
      expect(currentScore().parts[0]!.measures[0]!.sequences[1]!.content[0]).toMatchObject({
        type: "event",
        duration: { base: "whole" },
        rest: {},
      });
    });
  });

  it("records hidden-rest conversion in undo and redo history", async () => {
    const user = userEvent.setup();
    render(withProviders(<HistoryHarness elementId="p0/m0/s1/rest1" />));

    await user.click(await screen.findByRole("checkbox", { name: "Hidden" }));
    await waitFor(() => expect(currentScore().parts[0]!.measures[0]!.sequences[1]!.content[0]?.type).toBe("space"));

    const undo = screen.getByRole("button", { name: "Undo inspector edit" });
    await waitFor(() => expect(undo.hasAttribute("disabled")).toBe(false));
    await user.click(undo);
    await waitFor(() => expect(currentScore().parts[0]!.measures[0]!.sequences[1]!.content[0]?.type).toBe("event"));

    const redo = screen.getByRole("button", { name: "Redo inspector edit" });
    await waitFor(() => expect(redo.hasAttribute("disabled")).toBe(false));
    await user.click(redo);
    await waitFor(() => expect(currentScore().parts[0]!.measures[0]!.sequences[1]!.content[0]?.type).toBe("space"));
  });

  it("opens the panel and shows the slur section for a grace-note slur", async () => {
    render(withProviders(<GraceSlurHarness elementId="slur/g1/ev1" />));

    // Regression: a grace-note slur id (`slur/{graceId}/{principalId}`) failed
    // to resolve a selection target, so the inspector rendered nothing.
    expect(await screen.findByTestId("notation-inspector")).toBeTruthy();

    const slurTarget = (await screen.findByTestId("notation-slur-target")) as HTMLInputElement;
    expect(slurTarget.value).toBe("ev1");
  });

  it("edits a grace-note slur's line type", async () => {
    render(withProviders(<GraceSlurHarness elementId="slur/g1/ev1" />));

    const slurLineTypeSelect = (await screen.findByTestId("notation-slur-line-type")) as HTMLSelectElement;
    fireEvent.change(slurLineTypeSelect, { target: { value: "dashed" } });
    await waitFor(() => {
      expect((screen.getByTestId("notation-slur-line-type") as HTMLSelectElement).value).toBe("dashed");
    });
  });

  it("edits a selected portamento's style and text visibility", async () => {
    const user = userEvent.setup();
    render(withProviders(<Harness elementId="gliss/ev1/ev2" />));

    const kind = await screen.findByTestId("notation-glissando-kind");
    expect(kind.textContent).toContain("Portamento");
    expect(screen.getByTestId("notation-glissando-playback-type").textContent).toContain("Pitch bend");
    await user.click(screen.getByTestId("notation-glissando-playback-type"));
    await user.click(await screen.findByRole("option", { name: "Chromatic" }));

    await user.click(screen.getByTestId("notation-glissando-style"));
    await user.click(await screen.findByRole("option", { name: "Wavy" }));
    await user.click(screen.getByTestId("notation-glissando-show-text"));

    await waitFor(() => {
      expect(currentScore().parts[0]!.measures[0]!.sequences[0]!.content[0]).toMatchObject({
        glissandos: [
          {
            target: "ev2",
            kind: "portamento",
            style: "wavy",
            text: "port.",
            showText: false,
            playbackType: "chromatic",
          },
        ],
      });
    });
    expect(screen.queryByTestId("notation-glissando-text")).toBeNull();
    expect(JSON.stringify(currentMnx())).toContain('"kind":"portamento"');
    expect(JSON.stringify(currentMnx())).toContain('"text":"port."');
    expect(JSON.stringify(currentMnx())).toContain('"showText":false');
    expect(JSON.stringify(currentMnx())).toContain('"playbackType":"chromatic"');
  });

  it("enables a trill extension to the end of the selected note", async () => {
    const user = userEvent.setup();
    render(withProviders(<Harness elementId="p0/m0/s0/ev1/trill" />));

    const showExtension = (await screen.findByTestId("notation-trill-show-extension")) as HTMLInputElement;
    expect(showExtension.checked).toBe(false);
    await user.click(showExtension);

    await waitFor(() => {
      const event = currentScore().parts[0]!.measures[0]!.sequences[0]!.content[0]!;
      expect(event.type === "event" ? event.markings?.trill?.extension : undefined).toEqual({
        target: "ev1",
        targetEdge: "end",
      });
    });
    expect(JSON.stringify(currentMnx())).toContain('"extension":{"target":"ev1","targetEdge":"end"}');
  });

  it("commits an edited glissando endpoint after the field loses focus", async () => {
    const user = userEvent.setup();
    render(withProviders(<Harness elementId="gliss/ev1/ev2" />));
    const target = await screen.findByTestId("notation-glissando-target");

    await user.clear(target);
    await user.type(target, "ev3");
    expect(
      (currentScore().parts[0]!.measures[0]!.sequences[0]!.content[0] as { glissandos?: { target: string }[] })
        .glissandos?.[0]?.target,
    ).toBe("ev2");

    await user.tab();
    await waitFor(() =>
      expect(
        (currentScore().parts[0]!.measures[0]!.sequences[0]!.content[0] as { glissandos?: { target: string }[] })
          .glissandos?.[0]?.target,
      ).toBe("ev3"),
    );
  });

  it("shows the grace note's own slur when the grace note is selected directly", async () => {
    render(withProviders(<GraceSlurHarness elementId="p0/m0/s0/ev1/grace/g1" />));

    // The grace element id must resolve to the grace event, not its principal
    // (which carries no slur), so the slur section reflects the grace's slur.
    const slurTarget = (await screen.findByTestId("notation-slur-target")) as HTMLInputElement;
    expect(slurTarget.value).toBe("ev1");
  });
});

describe("sectionForElementType", () => {
  it("maps event types to event section", () => {
    expect(sectionForElementType("event")).toBe("event");
    expect(sectionForElementType("rest")).toBe("event");
  });

  it("maps markings types to markings section", () => {
    expect(sectionForElementType("articulation")).toBe("markings");
    expect(sectionForElementType("fermata")).toBe("markings");
    expect(sectionForElementType("ornament")).toBe("markings");
    expect(sectionForElementType("trill")).toBe("markings");
    expect(sectionForElementType("fingering")).toBe("markings");
    expect(sectionForElementType("arpeggio")).toBe("markings");
    expect(sectionForElementType("tremolo")).toBe("markings");
    expect(sectionForElementType("breath")).toBe("markings");
  });

  it("maps directions types to directions section", () => {
    expect(sectionForElementType("dynamic")).toBe("directions");
    expect(sectionForElementType("hairpin")).toBe("directions");
    expect(sectionForElementType("pedal")).toBe("directions");
    expect(sectionForElementType("ottava")).toBe("directions");
    expect(sectionForElementType("expression")).toBe("directions");
    expect(sectionForElementType("chord-symbol")).toBe("directions");
  });

  it("maps global directions types to directions section", () => {
    expect(sectionForElementType("tempo")).toBe("directions");
    expect(sectionForElementType("rehearsal")).toBe("directions");
    expect(sectionForElementType("jump")).toBe("directions");
    expect(sectionForElementType("volta")).toBe("directions");
    expect(sectionForElementType("caesura")).toBe("directions");
  });

  it("maps tie and slur to their sections", () => {
    expect(sectionForElementType("tie")).toBe("tie");
    expect(sectionForElementType("slur")).toBe("slur");
  });

  it("maps measure-level types to measure section", () => {
    expect(sectionForElementType("barline")).toBe("measure");
    expect(sectionForElementType("clef")).toBe("measure");
    expect(sectionForElementType("key-signature")).toBe("measure");
    expect(sectionForElementType("time-signature")).toBe("measure");
    expect(sectionForElementType("measure-number")).toBe("measure");
  });

  it("maps structural types to layout section", () => {
    expect(sectionForElementType("beam")).toBe("layout");
    expect(sectionForElementType("tuplet")).toBe("layout");
    expect(sectionForElementType("grace-note")).toBe("layout");
  });

  it("returns null for unknown types", () => {
    expect(sectionForElementType("unknown")).toBeNull();
  });
});
