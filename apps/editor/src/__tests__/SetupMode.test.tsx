/** Setup-mode ensemble and performer roster coverage; opening score details now live in New Project. */
import { useEffect, type ReactNode } from "react";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Score } from "@viritura/core";
import { TooltipPrimitives } from "@viritura/ui";
import { EnsemblePicker } from "../components/modes/setup/EnsemblePicker";
import { InstrumentsMode } from "../components/parts/InstrumentsMode";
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
    { id: "picc", name: "Piccolo", measures: [{ sequences: [] }, { sequences: [] }, { sequences: [] }] },
    { id: "ob", name: "Oboe", measures: [{ sequences: [] }, { sequences: [] }, { sequences: [] }] },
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
  ],
};

let latestScore: Score | null = null;

function SeedScore({ children }: { readonly children: ReactNode }) {
  const { loadScore } = useDocumentActions();
  const score = useDocumentStore((s) => s.score);
  useEffect(() => loadScore(ROSTER_SCORE), [loadScore]);
  useEffect(() => {
    latestScore = score;
  }, [score]);
  return score ? children : null;
}

function renderRoster() {
  render(
    <TooltipPrimitives.Provider delayDuration={0}>
      <DocumentProvider>
        <SeedScore>
          <InstrumentsMode onAddInstrument={vi.fn()} onRemoveInstrument={vi.fn()} />
        </SeedScore>
      </DocumentProvider>
    </TooltipPrimitives.Provider>,
  );
}

describe("Setup mode: performer roster", () => {
  it("lists a doubling player once, with its instruments and entry bars nested", () => {
    renderRoster();
    const groups = screen.getAllByTestId("performer-roster-group");
    expect(groups).toHaveLength(1);
    const group = within(groups[0]!);
    expect(group.getByText("Flute 2 / Piccolo")).toBeTruthy();
    expect(group.getByText("2 instruments")).toBeTruthy();
    expect(group.getByText("bars 1, 3")).toBeTruthy();
    expect(group.getByText("bar 2")).toBeTruthy();
    expect(group.queryByText("Oboe")).toBeNull();
    expect(screen.getByText("Oboe")).toBeTruthy();
  });

  it("names the player from its header", () => {
    renderRoster();
    fireEvent.click(screen.getByText("Flute 2 / Piccolo"));
    const input = screen.getByPlaceholderText("Flute 2 / Piccolo");
    fireEvent.change(input, { target: { value: "Flute 2" } });
    fireEvent.blur(input);
    expect(latestScore?.performers?.[0]?.name).toBe("Flute 2");
  });

  it("offers another instrument for the player from its menu", async () => {
    const user = userEvent.setup();
    renderRoster();
    await user.click(screen.getByRole("button", { name: "Player actions for Flute 2 / Piccolo" }));
    await user.click(await screen.findByText("Add instrument for this player"));
    expect(await screen.findByText("Add instrument for Flute 2 / Piccolo")).toBeTruthy();
  });
});
