// @vitest-environment happy-dom
import { describe, it, expect, beforeEach } from "vitest";
import { createElement, useEffect } from "react";
import { createRoot } from "react-dom/client";
import { act } from "react";
import { Toolbar } from "../components/Toolbar";
import { noteInputActions, resetNoteInputStore } from "../store/noteInputStore";
import { DocumentProvider, useDocument, useDocumentActions } from "../store/DocumentContext";
import { useSelectionActions, resetSelectionStore } from "../store/selectionStore";
import { TooltipPrimitives } from "@viritura/ui";
import type { Score } from "@viritura/core";

function renderToolbar(): HTMLDivElement {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  act(() => {
    root.render(
      createElement(TooltipPrimitives.Provider, null, createElement(DocumentProvider, null, createElement(Toolbar))),
    );
  });
  return container;
}

interface ToolbarHarness {
  loadScore: (score: Score) => void;
  selectElement: (elementId: string) => void;
  getScore: () => Score | null;
}

function HarnessBridge({ onReady }: { onReady: (h: ToolbarHarness) => void }) {
  const { loadScore } = useDocumentActions();
  const { score } = useDocument();
  const { selectElement } = useSelectionActions();

  useEffect(() => {
    onReady({ loadScore, selectElement, getScore: () => score });
  }, [onReady, loadScore, selectElement, score]);

  return null;
}

function renderToolbarWithHarness(): { container: HTMLDivElement; harness: ToolbarHarness } {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  let harness: ToolbarHarness | null = null;

  act(() => {
    root.render(
      createElement(
        TooltipPrimitives.Provider,
        null,
        createElement(
          DocumentProvider,
          null,
          createElement(HarnessBridge, {
            onReady: (h: ToolbarHarness) => {
              harness = h;
            },
          }),
          createElement(Toolbar),
        ),
      ),
    );
  });

  if (!harness) throw new Error("Harness not initialized");
  return {
    container,
    harness: {
      loadScore: (score) => harness!.loadScore(score),
      selectElement: (elementId) => harness!.selectElement(elementId),
      getScore: () => harness!.getScore(),
    },
  };
}

function getByTestId(container: HTMLElement, testId: string): HTMLElement {
  const el = container.querySelector(`[data-testid="${testId}"]`);
  if (!el) throw new Error(`Element with testid "${testId}" not found`);
  return el as HTMLElement;
}

function click(el: HTMLElement): void {
  act(() => {
    el.click();
  });
}

describe("Toolbar", () => {
  beforeEach(() => {
    resetNoteInputStore();
    resetSelectionStore();
  });

  it("renders the toolbar with correct role", () => {
    const c = renderToolbar();
    expect(c.querySelector('[role="toolbar"]')).not.toBeNull();
  });

  it("renders note input toggle button", () => {
    const c = renderToolbar();
    const btn = getByTestId(c, "toolbar-note-input");
    expect(btn.getAttribute("aria-pressed")).toBe("false");
  });

  it("toggles note input active state on click", () => {
    const c = renderToolbar();
    const btn = getByTestId(c, "toolbar-note-input");
    click(btn);
    expect(btn.getAttribute("aria-pressed")).toBe("true");
    click(btn);
    expect(btn.getAttribute("aria-pressed")).toBe("false");
  });

  it("renders all 5 default duration buttons", () => {
    const c = renderToolbar();
    for (const id of ["1", "2", "4", "8", "16"]) {
      expect(getByTestId(c, `toolbar-duration-${id}`)).toBeDefined();
    }
  });

  it("renders the rhythm source selector beside duration controls", () => {
    const c = renderToolbar();
    const rhythmSource = getByTestId(c, "toolbar-rhythm-source");
    const durationGroup = c.querySelector('[role="group"][aria-label="Duration"]');
    expect(rhythmSource.getAttribute("aria-label")).toBe("Follow source: Manual entry");
    expect(rhythmSource.getAttribute("data-active")).toBeNull();
    expect(rhythmSource.querySelector("svg")).not.toBeNull();
    expect(rhythmSource.querySelector("[data-select-corner]")).not.toBeNull();
    expect(rhythmSource.querySelectorAll("svg")).toHaveLength(1);
    expect(rhythmSource.textContent).not.toContain("Manual");
    expect(rhythmSource.compareDocumentPosition(durationGroup!)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
  });

  it("offers opt-in markings without changing the selected rhythm source", () => {
    const c = renderToolbar();
    const trigger = getByTestId(c, "toolbar-rhythm-source");
    act(() => noteInputActions.setRhythmSource({ partIndex: 0, staffIndex: 0, voice: 1 }));
    click(trigger);
    const dialog = document.querySelector('[role="dialog"]')!;
    expect(dialog.querySelector("details")).toBeNull();
    const switches = Array.from(dialog.querySelectorAll<HTMLInputElement>('[role="switch"]'));
    expect(switches.map((control) => control.labels?.[1]?.textContent)).toEqual([
      "Rhythm",
      "Articulations",
      "Written dynamics",
      "Slurs",
    ]);
    expect(switches[0]?.checked && switches[0].disabled).toBe(true);
    expect(switches.slice(1).every((control) => !control.checked)).toBe(true);
    click(switches[3]!);
    expect(switches[3]?.checked).toBe(true);
    expect(trigger.getAttribute("data-active")).toBe("true");
    expect(trigger.getAttribute("aria-label")).toContain("also copying slurs");
  });

  it("filters long source lists and selects the first match with Enter", () => {
    const { container, harness } = renderToolbarWithHarness();
    const names = [
      "Flute",
      "Oboe",
      "Clarinet",
      "Bassoon",
      "Horn",
      "Trumpet",
      "Timpani",
      "Violin I",
      "Violin II",
      "Cello",
    ];
    const score: Score = {
      mnx: { version: 1 },
      global: { measures: [{ time: { count: 4, unit: 4 } }] },
      parts: names.map((name, index) => ({
        name,
        measures: [
          {
            sequences: [
              {
                content: [
                  {
                    type: "event",
                    id: `e${index}`,
                    duration: { base: "whole" },
                    notes: [{ id: `n${index}`, pitch: { step: "C", octave: 4 } }],
                  },
                ],
              },
            ],
          },
        ],
      })),
    };
    act(() => harness.loadScore(score));
    click(getByTestId(container, "toolbar-rhythm-source"));
    const dialog = document.querySelector('[role="dialog"]')!;
    const search = dialog.querySelector<HTMLInputElement>('input[type="search"]')!;
    const type = (value: string) =>
      act(() => {
        const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
        setter.call(search, value);
        search.dispatchEvent(new Event("input", { bubbles: true }));
      });
    type("violin");
    const rows = () =>
      Array.from(dialog.querySelectorAll('[aria-label="Rhythm source"] button')).map((row) => row.textContent);
    expect(rows()).toEqual(["Violin I", "Violin II"]);
    type("piccolo");
    expect(dialog.textContent).toContain("No matching instruments.");
    type("cello");
    act(() => {
      search.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    });
    expect(getByTestId(container, "toolbar-rhythm-source").getAttribute("aria-label")).toBe("Follow source: Cello");
  });

  it("makes rhythm reading and manual durations mutually exclusive", () => {
    const c = renderToolbar();
    act(() => {
      noteInputActions.setRhythmSource({ partIndex: 0, staffIndex: 0, voice: 1 });
    });
    const rhythmSource = getByTestId(c, "toolbar-rhythm-source");
    const halfNote = getByTestId(c, "toolbar-duration-2");
    expect(rhythmSource.getAttribute("data-active")).toBe("true");
    expect(c.querySelector('[data-testid^="toolbar-duration-"][aria-pressed="true"]')).toBeNull();

    click(halfNote);

    expect(rhythmSource.getAttribute("data-active")).toBeNull();
    expect(halfNote.getAttribute("aria-pressed")).toBe("true");
  });

  it("keeps lyric entry in the palette instead of duplicating it in the toolbar", () => {
    const c = renderToolbar();
    expect(c.querySelector('[data-testid="toolbar-lyrics"]')).toBeNull();
  });

  it("uses a compact accessible voice selector", () => {
    const c = renderToolbar();
    const voice = getByTestId(c, "toolbar-voice");
    expect(voice.getAttribute("aria-label")).toBe("Voice");
    expect(voice.textContent).toContain("↑1");
    expect(voice.querySelector("[data-select-corner]")).not.toBeNull();
    expect(voice.querySelector("svg")).toBeNull();
  });

  it("orders duration buttons from shortest to longest", () => {
    const c = renderToolbar();
    const durationGroup = c.querySelector('[role="group"][aria-label="Duration"]');
    if (!durationGroup) throw new Error("Duration group not found");
    const toggle = durationGroup.querySelector<HTMLElement>('[aria-label="Toggle extended durations"]');
    if (!toggle) throw new Error("Extended duration toggle not found");

    click(toggle);

    const durationIds = Array.from(durationGroup.querySelectorAll('[data-testid^="toolbar-duration-"]')).map((button) =>
      button.getAttribute("data-testid"),
    );
    expect(durationIds).toEqual([
      "toolbar-duration-256",
      "toolbar-duration-128",
      "toolbar-duration-64",
      "toolbar-duration-32",
      "toolbar-duration-16",
      "toolbar-duration-8",
      "toolbar-duration-4",
      "toolbar-duration-2",
      "toolbar-duration-1",
      "toolbar-duration-breve",
      "toolbar-duration-longa",
      "toolbar-duration-maxima",
    ]);
  });

  it("quarter note is active by default", () => {
    const c = renderToolbar();
    expect(getByTestId(c, "toolbar-duration-4").getAttribute("aria-pressed")).toBe("true");
  });

  it("shows both mode-specific natural shortcuts in the button label", () => {
    const c = renderToolbar();
    const natural = getByTestId(c, "toolbar-accidental-natural");

    expect(natural.getAttribute("aria-label")).toBe("Natural (\\ note input; 0 normal mode)");
  });

  it("clicking duration button changes active duration", () => {
    const c = renderToolbar();
    const halfBtn = getByTestId(c, "toolbar-duration-2");
    const quarterBtn = getByTestId(c, "toolbar-duration-4");
    click(halfBtn);
    expect(halfBtn.getAttribute("aria-pressed")).toBe("true");
    expect(quarterBtn.getAttribute("aria-pressed")).toBe("false");
  });

  it("renders rest button", () => {
    const c = renderToolbar();
    expect(getByTestId(c, "toolbar-rest")).toBeDefined();
  });

  it("keeps beam editing out of the note-input toolbar", () => {
    const c = renderToolbar();
    expect(c.querySelector('[data-testid="toolbar-beam-break"]')).toBeNull();
    expect(c.querySelector('[data-testid="toolbar-beam-together"]')).toBeNull();
  });

  it("toggles rest on click", () => {
    const c = renderToolbar();
    const btn = getByTestId(c, "toolbar-rest");
    expect(btn.getAttribute("aria-pressed")).toBe("false");
    click(btn);
    expect(btn.getAttribute("aria-pressed")).toBe("true");
    click(btn);
    expect(btn.getAttribute("aria-pressed")).toBe("false");
  });

  it("renders dot long-press button", () => {
    const c = renderToolbar();
    expect(getByTestId(c, "toolbar-dot")).toBeDefined();
  });

  it("renders 3 default accidental buttons", () => {
    const c = renderToolbar();
    for (const acc of ["flat", "natural", "sharp"]) {
      expect(getByTestId(c, `toolbar-accidental-${acc}`)).toBeDefined();
    }
  });

  it("clicking accidental button activates it", () => {
    const c = renderToolbar();
    const sharp = getByTestId(c, "toolbar-accidental-sharp");
    expect(sharp.getAttribute("aria-pressed")).toBe("false");
    click(sharp);
    expect(sharp.getAttribute("aria-pressed")).toBe("true");
  });

  it("clicking same accidental toggles it off", () => {
    const c = renderToolbar();
    const sharp = getByTestId(c, "toolbar-accidental-sharp");
    click(sharp);
    click(sharp);
    expect(sharp.getAttribute("aria-pressed")).toBe("false");
  });

  it("clicking different accidental switches selection", () => {
    const c = renderToolbar();
    const sharp = getByTestId(c, "toolbar-accidental-sharp");
    const flat = getByTestId(c, "toolbar-accidental-flat");
    click(sharp);
    expect(sharp.getAttribute("aria-pressed")).toBe("true");
    click(flat);
    expect(flat.getAttribute("aria-pressed")).toBe("true");
    expect(sharp.getAttribute("aria-pressed")).toBe("false");
  });

  it("applies a toolbar accidental only to the selected chord notehead", () => {
    const { container, harness } = renderToolbarWithHarness();
    const score: Score = {
      mnx: { version: 1 },
      global: { measures: [{ time: { count: 4, unit: 4 } }] },
      parts: [
        {
          name: "Harp",
          measures: [
            {
              sequences: [
                {
                  content: [
                    {
                      type: "event",
                      id: "chord",
                      duration: { base: "whole" },
                      notes: [
                        { id: "c", pitch: { step: "C", octave: 4 } },
                        { id: "e", pitch: { step: "E", octave: 4 } },
                        { id: "g", pitch: { step: "G", octave: 4 } },
                      ],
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
      harness.loadScore(score);
      harness.selectElement("p0/m0/s0/chord/n1");
    });

    click(getByTestId(container, "toolbar-accidental-flat"));

    const chord = harness.getScore()!.parts[0]!.measures[0]!.sequences[0]!.content[0]!;
    expect(chord.type).toBe("event");
    if (chord.type !== "event") return;
    expect(chord.notes!.map((note) => note.pitch.alter)).toEqual([undefined, -1, undefined]);
  });

  it("has correct aria roles for button groups", () => {
    const c = renderToolbar();
    const groups = c.querySelectorAll('[role="group"]');
    expect(groups.length).toBeGreaterThanOrEqual(2);
  });

  it("renders separators between groups", () => {
    const c = renderToolbar();
    const separators = c.querySelectorAll('[role="separator"]');
    expect(separators.length).toBeGreaterThanOrEqual(4);
  });
});
