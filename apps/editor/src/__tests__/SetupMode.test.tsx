/** Setup-mode ensemble and performer roster coverage; opening score details now live in New Project. */
import { useEffect, type ComponentProps, type ReactNode } from "react";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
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
  const row = screen.getAllByTestId("performer-row").find((item) => within(item).queryAllByText(name).length > 0);
  fireEvent.click(within(row!).getAllByRole("button")[0]!);
}

describe("Setup mode: Performers tab", () => {
  it("lists every player once, with the instruments they hold and no bar numbers", () => {
    renderRoster();
    const rows = screen.getAllByTestId("performer-row");
    expect(rows.map((row) => row.textContent)).toEqual([
      "Flute 2 / PiccoloFlute 2, Piccolo",
      "OboeOboe",
      "PercussionSnare Drum, Bass Drum",
    ]);
    expect(screen.queryByText(/\bbars?\b/)).toBeNull();
  });

  it("opens a performer page with its names, instruments and change-label settings", async () => {
    const user = userEvent.setup();
    renderRoster();
    openPerformer("Flute 2 / Piccolo");
    expect(screen.getByRole("heading", { name: "Flute 2 / Piccolo" })).toBeTruthy();
    expect(screen.getByText("Sounds an octave higher")).toBeTruthy();
    const name = screen.getByRole("textbox", { name: "Name" });
    expect(name.getAttribute("placeholder")).toBe("Flute 2 / Piccolo");
    fireEvent.change(name, { target: { value: "Flute 2" } });
    fireEvent.blur(name);
    expect(latestScore?.performers?.[0]?.name).toBe("Flute 2");
    await user.click(screen.getByRole("combobox", { name: "Label at each change" }));
    await user.click(screen.getByRole("option", { name: "Hide", exact: true }));
    expect(latestScore?.performers?.[0]?.showChangeLabel).toBe(false);
    fireEvent.click(screen.getByRole("button", { name: "Back to performers" }));
    expect(screen.getAllByTestId("performer-row")).toHaveLength(3);
  });

  it("drills from a performer into one instrument and back", () => {
    renderRoster();
    openPerformer("Flute 2 / Piccolo");
    fireEvent.click(screen.getByRole("button", { name: "Piccolo: Sounds an octave higher" }));
    expect(screen.getByRole("heading", { name: "Piccolo" })).toBeTruthy();
    expect(screen.getByText("Transposition and tuning")).toBeTruthy();
    expect(screen.queryByRole("heading", { name: "Flute 2 / Piccolo" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Back to Flute 2 / Piccolo" }));
    expect(screen.getByRole("heading", { name: "Flute 2 / Piccolo" })).toBeTruthy();
  });

  it("says a performer without instrument changes plays together, with no change-label settings", () => {
    renderRoster();
    openPerformer("Percussion");
    expect(screen.getByText("Plays these instruments at the same time.")).toBeTruthy();
    expect(screen.queryByRole("combobox", { name: "Label at each change" })).toBeNull();
  });

  it("opens a page for a single-instrument player too", () => {
    renderRoster();
    openPerformer("Oboe");
    expect(screen.getByRole("heading", { name: "Oboe" })).toBeTruthy();
    expect(screen.queryByRole("textbox", { name: "Name" })).toBeNull();
    expect(screen.getByRole("button", { name: "Add instrument for this player" })).toBeTruthy();
  });

  it("offers another instrument for the player from its menu", async () => {
    const user = userEvent.setup();
    renderRoster();
    await user.click(screen.getByRole("button", { name: "Actions for Flute 2 / Piccolo" }));
    await user.click(await screen.findByText("Add instrument for this player"));
    expect(await screen.findByText("Add instrument for Flute 2 / Piccolo")).toBeTruthy();
  });

  it("lists a player's changes, shows each bar in the score and highlights the player's staves", () => {
    const onGoToMeasure = vi.fn();
    const onSelectedPartsChange = vi.fn();
    renderRoster({ onGoToMeasure, onSelectedPartsChange });
    openPerformer("Flute 2 / Piccolo");
    expect(onSelectedPartsChange).toHaveBeenLastCalledWith(["fl", "picc"]);
    const changes = within(screen.getByRole("list", { name: "Changes" })).getAllByRole("listitem");
    expect(changes.map((item) => item.textContent)).toEqual(["Flute 2Bar 1", "PiccoloBar 2", "Flute 2Bar 3"]);
    fireEvent.click(screen.getByRole("button", { name: "Bar 2: Piccolo. Show in score" }));
    expect(onGoToMeasure).toHaveBeenCalledWith(1);
    fireEvent.click(screen.getByRole("button", { name: "Back to performers" }));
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
    expect(screen.getByText(/No changes yet/)).toBeTruthy();
    expect(screen.getByRole("combobox", { name: "Label at each change" })).toBeTruthy();
  });
});
