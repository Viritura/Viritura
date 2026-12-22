/** Setup-mode ensemble and performer roster coverage; opening score details now live in New Project. */
import { createRef, useEffect, type ComponentProps, type ReactNode } from "react";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Score } from "@viritura/core";
import { TooltipPrimitives } from "@viritura/ui";
import { EnsemblePicker } from "../components/modes/setup/EnsemblePicker";
import { PerformersMode } from "../components/parts/performers";
import { DocumentProvider, useDocumentActions, useDocumentStore } from "../store/DocumentContext";

afterEach(cleanup);

describe("Setup mode — ensemble picker", () => {
  it("groups templates by ensemble category", () => {
    render(
      <TooltipPrimitives.Provider delayDuration={0}>
        <EnsemblePicker onSelect={vi.fn()} />
      </TooltipPrimitives.Provider>,
    );

    for (const label of ["Solo", "Chamber Ensembles", "Vocal Ensembles", "Jazz", "Orchestras & Bands"]) {
      expect(screen.queryByText(label)).not.toBeNull();
    }
  });

  it("reports the chosen template id so a whole ensemble can be added at once", async () => {
    const user = userEvent.setup();
    const onSelect = vi.fn();
    render(
      <TooltipPrimitives.Provider delayDuration={0}>
        <EnsemblePicker onSelect={onSelect} />
      </TooltipPrimitives.Provider>,
    );

    await user.click(screen.getByText("String Quartet"));
    expect(onSelect).toHaveBeenCalledWith("string-quartet");
  });
});

const ROSTER_SCORE: Score = {
  mnx: { version: 1 },
  global: { measures: [{ id: "m1", time: { count: 4, unit: 4 } }, { id: "m2" }, { id: "m3" }] },
  parts: [
    { id: "fl", name: "Flute 2", measures: [{ sequences: [] }, { sequences: [] }, { sequences: [] }] },
    {
      id: "picc",
      name: "Piccolo",
      changeLabelText: "To Piccolo",
      transposition: { interval: { halfSteps: -12, staffDistance: -7 } },
      measures: [{ sequences: [] }, { sequences: [] }, { sequences: [] }],
    },
    { id: "ob", name: "Oboe", measures: [{ sequences: [] }, { sequences: [] }, { sequences: [] }] },
    { id: "sn", name: "Snare Drum", measures: [{ sequences: [] }, { sequences: [] }, { sequences: [] }] },
    { id: "bd", name: "Bass Drum", measures: [{ sequences: [] }, { sequences: [] }, { sequences: [] }] },
  ],
  performers: [
    {
      parts: ["fl", "picc"],
      instrumentChanges: [
        { location: { measure: "m1", position: { fraction: [0, 1] } }, part: "fl" },
        { location: { measure: "m2", position: { fraction: [0, 1] } }, part: "picc" },
        { location: { measure: "m3", position: { fraction: [0, 1] } }, part: "fl" },
      ],
    },
    { name: "Percussion", parts: ["sn", "bd"] },
  ],
};

let latestScore: Score | null = null;

function SeedScore({ children, seed }: { readonly children: ReactNode; readonly seed: Score }) {
  const { loadScore } = useDocumentActions();
  const score = useDocumentStore((s) => s.score);
  useEffect(() => loadScore(seed), [loadScore, seed]);
  useEffect(() => {
    latestScore = score;
  }, [score]);
  return score ? children : null;
}

function renderRoster(props: Partial<ComponentProps<typeof PerformersMode>> = {}, seed: Score = ROSTER_SCORE) {
  render(
    <TooltipPrimitives.Provider delayDuration={0}>
      <DocumentProvider>
        <SeedScore seed={seed}>
          <PerformersMode onAddInstrument={vi.fn()} onRemoveInstrument={vi.fn()} {...props} />
        </SeedScore>
      </DocumentProvider>
    </TooltipPrimitives.Provider>,
  );
}

function openPerformer(name: string) {
  const trigger = screen
    .getAllByTestId("performer-row")
    .map((row) => within(row).getAllByRole("button")[0])
    .find((button) => button?.textContent === name);
  expect(trigger).toBeDefined();
  fireEvent.click(trigger!);
}

describe("Setup mode: Performers tab", () => {
  it("lists each player once with only their name", () => {
    renderRoster();
    const rows = screen.getAllByTestId("performer-row");
    expect(rows.map((row) => row.textContent)).toEqual(["Flute 2 / Piccolo", "Oboe", "Percussion"]);
    expect(screen.queryByText(/\bbars?\b/)).toBeNull();
  });

  it("expands a performer below its row with its names, instruments and change-label settings", async () => {
    const user = userEvent.setup();
    renderRoster();
    openPerformer("Flute 2 / Piccolo");
    const trigger = screen.getByRole("button", { name: "Flute 2 / Piccolo" });
    expect(trigger.getAttribute("aria-expanded")).toBe("true");
    const details = screen.getByRole("region", { name: "Flute 2 / Piccolo" });
    expect(trigger.getAttribute("aria-controls")).toBe(details.id);
    expect(screen.getAllByTestId("performer-row")[0]?.contains(details)).toBe(true);
    expect(screen.getAllByTestId("performer-row")).toHaveLength(3);
    const name = screen.getByRole("textbox", { name: "Performer name" });
    expect(name.getAttribute("placeholder")).toBe("Flute 2 / Piccolo");
    expect(screen.getByRole("textbox", { name: "Performer short name" })).toBeTruthy();
    fireEvent.change(name, { target: { value: "Flute 2" } });
    fireEvent.blur(name);
    expect(latestScore?.performers?.[0]?.name).toBe("Flute 2");
    const changeSettings = within(details).getByRole("region", { name: "Instrument changes" });
    const instruments = within(details).getByRole("region", { name: "Instruments" });
    expect(changeSettings.compareDocumentPosition(instruments) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    const warning = within(changeSettings).getByRole("textbox", { name: "Warning text" });
    const entry = within(changeSettings).getByRole("combobox", { name: "Entry label", exact: true });
    expect(warning.compareDocumentPosition(entry) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(warning).toHaveProperty("value", "To {instrument}");
    fireEvent.change(warning, { target: { value: "Prepare {instrument}" } });
    fireEvent.blur(warning);
    expect(latestScore?.performers?.[0]?.changeReminderTemplate).toBe("Prepare {instrument}");
    fireEvent.change(warning, { target: { value: " " } });
    fireEvent.blur(warning);
    expect(latestScore?.performers?.[0]?.changeReminderTemplate).toBeUndefined();
    expect(warning).toHaveProperty("value", "To {instrument}");
    await user.click(entry);
    await user.click(screen.getByRole("option", { name: "Hide", exact: true }));
    expect(latestScore?.performers?.[0]?.showChangeLabel).toBe(false);
    fireEvent.click(trigger);
    expect(trigger.getAttribute("aria-expanded")).toBe("false");
    expect(screen.queryByRole("region", { name: "Flute 2" })).toBeNull();
  });

  it("uses the chosen entry label name instead of saved text without changing the warning", async () => {
    const user = userEvent.setup();
    renderRoster();
    openPerformer("Flute 2 / Piccolo");
    const name = screen.getByRole("combobox", { name: "Entry label name" });
    expect(name.textContent).toBe("Saved text");
    for (const choice of ["Short name", "Long name"]) {
      await user.click(name);
      await user.click(screen.getByRole("option", { name: choice }));
      expect(name.textContent).toBe(choice);
      expect(latestScore?.performers?.[0]?.changeLabelName).toBe(choice === "Short name" ? "short" : "long");
    }
    expect(latestScore?.parts[1]?.changeLabelText).toBe("To Piccolo");
    expect(latestScore?.performers?.[0]?.changeReminderTemplate).toBeUndefined();
  });

  it("expands and collapses the instrument inside the performer without hiding the roster", async () => {
    const user = userEvent.setup();
    renderRoster();
    openPerformer("Flute 2 / Piccolo");
    const instruments = screen.getByRole("region", { name: "Instruments" });
    const piccolo = within(instruments).getByRole("button", { name: "Piccolo" });
    expect(piccolo.textContent).toBe("Piccolo");
    piccolo.focus();
    await user.keyboard("{Enter}");
    const settings = within(instruments).getByRole("region", { name: "Piccolo settings" });
    expect(piccolo.getAttribute("aria-expanded")).toBe("true");
    expect(piccolo.getAttribute("aria-controls")).toBe(settings.id);
    expect(within(settings).getByRole("textbox", { name: "Instrument name" })).toHaveProperty("value", "Piccolo");
    expect(within(settings).getByRole("textbox", { name: "Instrument short name" })).toBeTruthy();
    expect(within(settings).getByText("Sounds an octave higher")).toBeTruthy();
    expect(within(settings).queryByRole("combobox", { name: "Entry label name" })).toBeNull();
    expect(screen.getByRole("button", { name: "Oboe" })).toBeTruthy();
    expect(within(instruments).getByRole("button", { name: "Flute 2" })).toBeTruthy();
    expect(document.activeElement).toBe(piccolo);
    await user.keyboard("{Enter}");
    expect(piccolo.getAttribute("aria-expanded")).toBe("false");
    expect(within(instruments).queryByRole("region", { name: "Piccolo settings" })).toBeNull();
  });

  it("says a performer without instrument changes plays together, with no change-label settings", () => {
    renderRoster();
    openPerformer("Percussion");
    expect(screen.getByText("Plays these instruments at the same time.")).toBeTruthy();
    expect(screen.queryByRole("combobox", { name: "Change warning" })).toBeNull();
    expect(screen.queryByText(/^Change label:/)).toBeNull();
  });

  it("hides performer name fields when a performer holds only one instrument", () => {
    renderRoster({}, { ...ROSTER_SCORE, performers: [...ROSTER_SCORE.performers!, { parts: ["ob"] }] });
    openPerformer("Oboe");
    expect(screen.getByRole("region", { name: "Oboe" })).toBeTruthy();
    expect(screen.queryByRole("textbox", { name: "Performer name" })).toBeNull();
    expect(screen.queryByRole("textbox", { name: "Performer short name" })).toBeNull();
    expect(screen.queryByText(/Taken from the instrument/)).toBeNull();
    expect(screen.getByRole("button", { name: "Add instrument for this player" })).toBeTruthy();
  });

  it("offers another instrument for the player from its right-click menu", async () => {
    const user = userEvent.setup();
    renderRoster();
    expect(screen.queryByRole("button", { name: "Actions for Flute 2 / Piccolo" })).toBeNull();
    fireEvent.contextMenu(screen.getByRole("button", { name: "Flute 2 / Piccolo" }));
    await user.click(await screen.findByText("Add instrument for this player"));
    expect(await screen.findByText("Add instrument for Flute 2 / Piccolo")).toBeTruthy();
  });

  it("keeps player reordering in the right-click menu instead of the expanded actions", async () => {
    const user = userEvent.setup();
    const onReorderInstrument = vi.fn();
    renderRoster({ onReorderInstrument });
    openPerformer("Flute 2 / Piccolo");
    const actions = screen.getByRole("group", { name: "Actions for Flute 2 / Piccolo" });
    expect(within(actions).queryByRole("button", { name: /^Move / })).toBeNull();
    fireEvent.contextMenu(screen.getByRole("button", { name: "Flute 2 / Piccolo" }));
    const menu = await screen.findByRole("menu");
    expect(within(menu).getByRole("menuitem", { name: "Move up" })).toHaveProperty("disabled", true);
    await user.click(within(menu).getByRole("menuitem", { name: "Move down" }));
    expect(onReorderInstrument).toHaveBeenCalledWith("fl", "ob", true);
  });

  it("removes a player from its expanded actions and focuses the next player", async () => {
    const user = userEvent.setup();
    renderRoster();
    openPerformer("Oboe");
    await user.click(
      within(screen.getByRole("group", { name: "Actions for Oboe" })).getByRole("button", { name: "Remove player" }),
    );
    expect(latestScore?.parts.map((part) => part.id)).not.toContain("ob");
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Percussion" }));
  });

  it("reorders a player's instrument rows without editing the score", async () => {
    const user = userEvent.setup();
    renderRoster();
    const originalScore = latestScore;
    openPerformer("Flute 2 / Piccolo");
    const instruments = screen.getByRole("region", { name: "Instruments" });
    expect(within(instruments).queryByRole("button", { name: /^Actions for/ })).toBeNull();
    fireEvent.contextMenu(within(instruments).getByRole("button", { name: "Piccolo" }));
    const menu = await screen.findByRole("menu");
    expect(within(menu).getByRole("menuitem", { name: "Move down" })).toHaveProperty("disabled", true);
    await user.click(within(menu).getByRole("menuitem", { name: "Move up" }));
    expect(within(instruments).getAllByRole("button")[0]?.textContent).toBe("Piccolo");
    expect(latestScore).toBe(originalScore);
    openPerformer("Flute 2 / Piccolo");
    openPerformer("Flute 2 / Piccolo");
    expect(within(screen.getByRole("region", { name: "Instruments" })).getAllByRole("button")[0]?.textContent).toBe(
      "Piccolo",
    );
  });

  it("shows why the last player cannot be removed, even with multiple instruments", async () => {
    renderRoster(
      {},
      { ...ROSTER_SCORE, parts: ROSTER_SCORE.parts.slice(0, 2), performers: ROSTER_SCORE.performers?.slice(0, 1) },
    );
    openPerformer("Flute 2 / Piccolo");
    const remove = within(screen.getByRole("group", { name: "Actions for Flute 2 / Piccolo" })).getByRole("button", {
      name: "Remove player",
    });
    expect(remove).toHaveProperty("disabled", true);
    expect(document.getElementById(remove.getAttribute("aria-describedby")!)?.textContent).toBe(
      "A score needs at least one player.",
    );
  });

  it("follows successive staff selections, but ignores a staff shared by different players", () => {
    const staffNavigationRef = createRef<(partIds: readonly string[]) => void>();
    const onSelectedPartsChange = vi.fn();
    renderRoster({ staffNavigationRef, onSelectedPartsChange });
    act(() => staffNavigationRef.current?.(["fl", "picc"]));
    expect(screen.getByRole("region", { name: "Flute 2 / Piccolo" })).toBeTruthy();
    act(() => staffNavigationRef.current?.(["fl", "ob"]));
    expect(screen.getByRole("region", { name: "Flute 2 / Piccolo" })).toBeTruthy();
    act(() => staffNavigationRef.current?.(["ob"]));
    expect(screen.getByRole("region", { name: "Oboe" })).toBeTruthy();
    expect(screen.queryByRole("region", { name: "Flute 2 / Piccolo" })).toBeNull();
    expect(onSelectedPartsChange).toHaveBeenLastCalledWith([]);
    openPerformer("Oboe");
    expect(screen.queryByRole("region", { name: "Oboe" })).toBeNull();
  });

  it("highlights the player's staves without listing change locations", () => {
    const onSelectedPartsChange = vi.fn();
    renderRoster({ onSelectedPartsChange });
    openPerformer("Flute 2 / Piccolo");
    expect(onSelectedPartsChange).toHaveBeenLastCalledWith(["fl", "picc"]);
    expect(screen.queryByRole("list", { name: "Changes" })).toBeNull();
    openPerformer("Flute 2 / Piccolo");
    expect(onSelectedPartsChange).toHaveBeenLastCalledWith([]);
  });

  it("treats a doubling that shares a staff as switching before its first change", () => {
    const { instrumentChanges: _changes, ...doubling } = ROSTER_SCORE.performers![0]!;
    renderRoster(
      {},
      {
        ...ROSTER_SCORE,
        performers: [doubling, ROSTER_SCORE.performers![1]!],
        layouts: [
          {
            id: "full",
            content: [
              { type: "staff", sources: [{ part: "fl" }, { part: "picc" }] },
              { type: "staff", sources: [{ part: "ob" }] },
              { type: "staff", sources: [{ part: "sn" }] },
              { type: "staff", sources: [{ part: "bd" }] },
            ],
          },
        ],
      },
    );
    openPerformer("Flute 2 / Piccolo");
    expect(screen.queryByText("Plays these instruments at the same time.")).toBeNull();
    expect(screen.queryByText(/No changes yet/)).toBeNull();
    expect(screen.getByRole("combobox", { name: "Entry label", exact: true })).toBeTruthy();
  });
});
