import { useEffect, type ReactNode } from "react";
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it } from "vitest";
import type { Score } from "@viritura/core";
import { TooltipPrimitives } from "@viritura/ui";

import { HouseStylePanel } from "../components/modes/engrave/HouseStylePanel";
import { categoryReset } from "../components/modes/engrave/HouseStylePanel/categoryReset";
import { availableCategories } from "../components/SettingsDialog/settingsCategories";
import { DocumentProvider, useDocumentStore } from "../store/DocumentContext";

afterEach(cleanup);

const SCORE: Score = {
  mnx: { version: 1 },
  global: { measures: [{ time: { count: 4, unit: 4 } }] },
  parts: [{ id: "wind.flutes.flute", name: "Flute", measures: [{ sequences: [{ content: [] }] }] }],
  layouts: [{ id: "flute-layout", content: [{ type: "staff", sources: [{ part: "wind.flutes.flute" }] }] }],
  scores: [{ name: "Flute", layout: "flute-layout" }],
};

function WithScore({ children }: { readonly children: ReactNode }) {
  const loadScore = useDocumentStore((state) => state.loadScore);
  const loaded = useDocumentStore((state) => state.score !== null);
  const pageTurns = useDocumentStore((state) => state.score?.pageSetupDefaults?.part?.pageTurns);
  const chordSymbols = useDocumentStore((state) => state.score?.chordSymbolStyle);
  const instrumentChanges = useDocumentStore((state) => state.score?.instrumentChangeStyle);
  const textStyles = useDocumentStore((state) => state.score?.textStyles);
  const instrumentLabels = useDocumentStore((state) => state.score?.instrumentNameDisplayDefaults);
  useEffect(() => loadScore(SCORE, "house-style-test.mnx"), [loadScore]);
  return loaded ? (
    <>
      {children}
      <output hidden data-testid="stored-text-styles">
        {JSON.stringify(textStyles)}
      </output>
      <output hidden data-testid="stored-instrument-changes">
        {JSON.stringify(instrumentChanges)}
      </output>
      <output hidden data-testid="stored-instrument-labels">
        {JSON.stringify(instrumentLabels)}
      </output>
      <output hidden data-testid="stored-page-turns">
        {JSON.stringify(pageTurns)}
      </output>
      <output hidden data-testid="stored-chord-symbols">
        {JSON.stringify(chordSymbols)}
      </output>
    </>
  ) : null;
}

function renderPanel() {
  return render(
    <TooltipPrimitives.Provider delayDuration={0}>
      <DocumentProvider>
        <WithScore>
          <HouseStylePanel pageScope={{ kind: "profile", role: "part" }} pageSection={<p>Part page fields</p>} />
        </WithScore>
      </DocumentProvider>
    </TooltipPrimitives.Provider>,
  );
}

describe("HouseStylePanel", () => {
  it("resets page geometry without removing the profile's page turns", () => {
    const profile = { kind: "profile", role: "part" } as const;
    const score: Score = {
      ...SCORE,
      pageSetupDefaults: { part: { width: 250, pageTurns: { enabled: true, comfortableSecs: 8 } } },
    };
    const reset = categoryReset("page");
    const next = reset.reset(score, profile);
    expect(next.pageSetupDefaults?.part).toEqual({ pageTurns: { enabled: true, comfortableSecs: 8 } });
    expect(reset.isCustom(next, profile)).toBe(false);
    expect(categoryReset("page-turns").isCustom(next, profile)).toBe(true);
  });

  it("persists score-wide instrument-change visibility defaults", async () => {
    const user = userEvent.setup();
    renderPanel();
    await user.click(await screen.findByRole("button", { name: "Instrument Changes", exact: true }));
    const label = screen.getByRole("checkbox", { name: "Show label at change" });
    const reminder = screen.getByRole("checkbox", { name: "Show advance reminder" });
    expect(label).toHaveProperty("checked", true);
    expect(reminder).toHaveProperty("checked", true);
    await user.click(label);
    await user.click(reminder);
    expect(screen.getByTestId("stored-instrument-changes").textContent).toBe(
      '{"showChangeLabel":false,"showAdvanceReminder":false}',
    );
  });

  it("persists the instrument labels default for the edited role", async () => {
    const user = userEvent.setup();
    renderPanel();
    await user.click(await screen.findByRole("button", { name: "Instrument Labels", exact: true }));
    expect(screen.getByRole("combobox", { name: "Later systems" }).textContent).toContain("Hidden");
    await user.click(screen.getByRole("combobox", { name: "First system" }));
    await user.click(await screen.findByRole("option", { name: "Full" }));
    expect(screen.getByTestId("stored-instrument-labels").textContent).toBe(
      '{"part":{"firstSystem":"full","subsequentSystems":"hidden"}}',
    );
  });

  it("is the only navigation home for score text styles", () => {
    expect(availableCategories().some((category) => category.id === "text-styles")).toBe(false);
  });

  it("starts all house style categories collapsed", async () => {
    const user = userEvent.setup();
    renderPanel();

    expect(await screen.findByLabelText("Search house style")).toBeTruthy();
    expect(screen.queryByText("House Style")).toBeNull();
    const categories = [
      "Bar Numbers",
      "Chord Symbols",
      "Instrument Changes",
      "Instrument Labels",
      "Page Layout",
      "Page Turns",
      "Text Styles",
      "Time Signatures",
    ];
    const panel = screen.getByTestId("house-style-panel");
    expect(
      within(panel)
        .getAllByRole("button", { expanded: false })
        .filter((button) => !button.hasAttribute("aria-haspopup"))
        .map((button) => button.textContent?.trim()),
    ).toEqual(categories);
    for (const name of categories) {
      expect(screen.getByRole("button", { name, exact: true }).getAttribute("aria-expanded")).toBe("false");
    }
    expect(screen.queryByText("Part page fields")).toBeNull();
    expect(screen.getByRole("button", { name: "Expand all House Style sections" })).toHaveProperty("disabled", false);
    await user.click(screen.getByRole("button", { name: "Page Layout", exact: true }));
    expect(screen.getByText("Part page fields")).toBeTruthy();
    expect(screen.queryByLabelText("Time signature appearance scope")).toBeNull();
  });

  it("switches to score-persisted text styles", async () => {
    const user = userEvent.setup();
    renderPanel();

    await user.click(await screen.findByRole("button", { name: "Text Styles", exact: true }));

    expect((await screen.findAllByText("Title")).length).toBeGreaterThan(0);
    expect(screen.getByText(/Sizes are in staff spaces/)).toBeTruthy();
  });

  it("filters and expands matching categories while searching", async () => {
    const user = userEvent.setup();
    renderPanel();

    await user.type(await screen.findByLabelText("Search house style"), "font");

    expect(screen.queryByRole("button", { name: "Time Signatures", exact: true })).toBeNull();
    expect(screen.getByRole("button", { name: "Text Styles", exact: true }).getAttribute("aria-expanded")).toBe("true");
    expect(screen.getByText(/Sizes are in staff spaces/)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Collapse all House Style sections" })).toHaveProperty("disabled", true);

    await user.click(screen.getByRole("button", { name: "Clear search" }));
    expect(screen.getByLabelText("Search house style")).toHaveProperty("value", "");
    expect(screen.getByRole("button", { name: "Page Layout", exact: true }).getAttribute("aria-expanded")).toBe(
      "false",
    );
    expect(screen.getByRole("button", { name: "Text Styles" }).getAttribute("aria-expanded")).toBe("false");
    expect(screen.getByRole("button", { name: "Expand all House Style sections" })).toHaveProperty("disabled", false);

    await user.click(screen.getByRole("button", { name: "Time Signatures" }));
    await user.type(screen.getByLabelText("Search house style"), "font");
    await user.click(screen.getByRole("button", { name: "Clear search" }));
    expect(screen.getByRole("button", { name: "Time Signatures" }).getAttribute("aria-expanded")).toBe("true");
    const collapse = screen.getByRole("button", { name: "Collapse all House Style sections" });
    expect(collapse).toHaveProperty("disabled", false);
    await user.click(collapse);
    expect(screen.getByRole("button", { name: "Time Signatures", exact: true }).getAttribute("aria-expanded")).toBe(
      "false",
    );
    await user.click(screen.getByRole("button", { name: "Expand all House Style sections" }));
    expect(screen.getByRole("button", { name: "Time Signatures", exact: true }).getAttribute("aria-expanded")).toBe(
      "true",
    );
  });

  it("edits and resets the rehearsal-mark house style with the score font preview", async () => {
    const user = userEvent.setup();
    renderPanel();
    await user.click(await screen.findByRole("button", { name: "Text Styles", exact: true }));
    const row = screen.getByRole("button", { name: /Rehearsal marks/ });
    expect(within(row).getByText("Rehearsal marks", { selector: "span[aria-hidden]" }).style.fontFamily).toBe(
      "Arial, sans-serif",
    );
    await user.click(row);
    expect(screen.getByText("Centered in frame")).toBeTruthy();
    expect(screen.queryByRole("radiogroup", { name: "Alignment" })).toBeNull();
    const size = screen.getByRole("spinbutton", { name: "Size in staff spaces" });
    expect(size).toHaveProperty("value", "2.8");
    await user.clear(size);
    await user.type(size, "3.5");
    await user.tab();
    expect(screen.getByTestId("stored-text-styles").textContent).toContain('"rehearsalMark":{"size":3.5}');
    await user.click(screen.getByRole("combobox", { name: "Font family" }));
    await user.click(screen.getByRole("option", { name: "Libertinus Serif" }));
    expect(screen.getByTestId("stored-text-styles").textContent).toContain('"family":"serif"');
    expect(within(row).getByText("Rehearsal marks", { selector: "span[aria-hidden]" }).style.fontFamily).toContain(
      "Viritura Serif",
    );
    await user.click(screen.getByRole("button", { name: "Text Styles actions" }));
    await user.click(await screen.findByRole("menuitem", { name: "Reset to defaults" }));
    await user.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Reset" }));
    expect(screen.getByTestId("stored-text-styles").textContent).toBe("");
  });

  it("disables a category reset until the category has custom settings", async () => {
    const user = userEvent.setup();
    renderPanel();
    await user.click(await screen.findByRole("button", { name: "Chord Symbols actions" }));
    expect((await screen.findByRole("menuitem", { name: "Reset to defaults" })).getAttribute("data-disabled")).toBe("");
  });

  it("persists chord-symbol house style choices", async () => {
    const user = userEvent.setup();
    renderPanel();

    await user.click(await screen.findByRole("button", { name: "Chord Symbols", exact: true }));
    await user.click(screen.getByRole("radio", { name: "Plain text" }));

    const stored = screen.getByTestId("stored-chord-symbols").textContent ?? "";
    expect(stored).toContain('"majorSeventh":"maj"');
    expect(stored).toContain('"extensions":"baseline"');

    await user.click(screen.getAllByRole("button", { name: "Advanced" })[0]!);
    await user.click(screen.getByRole("radio", { name: "Minor lowercase" }));
    await user.click(screen.getByRole("radio", { name: "No suffix" }));

    const updated = screen.getByTestId("stored-chord-symbols").textContent ?? "";
    expect(updated).toContain('"rootCase":"lowercaseMinor"');
    expect(updated).toContain('"minor":"none"');
    expect(updated).toContain('"extensions":"baseline"');
  });

  it("shows and persists every page-turn control group", async () => {
    const user = userEvent.setup();
    renderPanel();

    await user.click(await screen.findByRole("button", { name: "Page Turns", exact: true }));

    expect(screen.getByRole("spinbutton", { name: "Comfortable" })).toBeTruthy();
    expect(screen.getByRole("spinbutton", { name: "V.S. threshold" })).toBeTruthy();
    expect(screen.getByRole("spinbutton", { name: "Minimum acceptable" })).toBeTruthy();
    expect(screen.getByRole("spinbutton", { name: "Fallback tempo" })).toBeTruthy();
    expect(screen.getByRole("spinbutton", { name: "Target fill" })).toBeTruthy();
    expect(screen.getByRole("spinbutton", { name: "Minimum fill" })).toBeTruthy();
    expect(screen.getByRole("spinbutton", { name: "Vertical justification" })).toBeTruthy();
    expect(screen.getByRole("combobox", { name: "Title page" })).toBeTruthy();
    expect(screen.getByRole("combobox", { name: "First-page binding" })).toBeTruthy();
    expect(screen.getByRole("checkbox", { name: "Allow partial music pages" })).toBeTruthy();
    expect(screen.getByRole("checkbox", { name: "Allow intentional blank pages" })).toBeTruthy();
    expect(screen.getByRole("checkbox", { name: "Emit V.S. and time marks" })).toBeTruthy();
    expect(screen.getByRole("spinbutton", { name: "Density" })).toBeTruthy();
    expect(screen.getByRole("spinbutton", { name: "Turn quality" })).toBeTruthy();
    expect(screen.getByRole("spinbutton", { name: "Sparse page" })).toBeTruthy();
    expect(screen.getByRole("spinbutton", { name: "Title page" })).toBeTruthy();
    expect(screen.getByRole("spinbutton", { name: "Blank page" })).toBeTruthy();
    expect(screen.getByRole("spinbutton", { name: "Time marking" })).toBeTruthy();

    const enable = screen.getByLabelText("Enable page-turn optimization");
    expect(enable).toHaveProperty("checked", true);
    await user.click(enable);
    await user.click(enable);
    const minimumFill = screen.getByRole("spinbutton", { name: "Minimum fill" });
    await user.clear(minimumFill);
    await user.type(minimumFill, "80");
    await user.tab();

    const stored = screen.getByTestId("stored-page-turns").textContent ?? "";
    expect(JSON.parse(stored)).toEqual({ enabled: true, minFillFraction: 0.8 });

    await user.click(screen.getByRole("button", { name: "Page Turns actions" }));
    await user.click(await screen.findByRole("menuitem", { name: "Reset to defaults" }));
    const dialog = screen.getByRole("dialog");
    expect(within(dialog).getByText(/for the Part profile\. Layouts keep their own custom settings\./)).toBeTruthy();
    await user.click(within(dialog).getByRole("button", { name: "Reset" }));
    expect(screen.getByTestId("stored-page-turns").textContent).toBe("");
  });
});
