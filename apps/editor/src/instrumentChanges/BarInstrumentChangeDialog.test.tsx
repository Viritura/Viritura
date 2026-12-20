import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Part, Score } from "@viritura/core";
import * as TooltipPrimitives from "@radix-ui/react-tooltip";
import { createDocumentStore } from "../store/documentStore";
import { restMeasure } from "../score/performerMutations";
import { BarInstrumentChangeDialogHost } from "./index";

vi.mock("sonner", () => ({ toast: { error: vi.fn() } }));
vi.mock("@viritura/score-viewer-react", () => ({
  ScoreView: ({ scoreIndex }: { scoreIndex: number }) => (
    <canvas aria-label={scoreIndex === 0 ? "Concert pitch preview" : "Written pitch preview"} />
  ),
}));
afterEach(cleanup);

const selection = {
  kind: "measure",
  startPartIndex: 0,
  endPartIndex: 0,
  startStaffIndex: 0,
  endStaffIndex: 0,
  startMeasure: 1,
  endMeasure: 1,
} as const;

const flute: Part = {
  id: "fl",
  name: "Flute",
  _x: { viritura: { instrumentId: "wind.flutes.flute" } },
  measures: [restMeasure({}), restMeasure({}), restMeasure({})],
};
const piccolo: Part = {
  id: "picc",
  name: "Piccolo",
  transposition: { interval: { halfSteps: -12, staffDistance: -7 } },
  _x: { viritura: { instrumentId: "wind.flutes.flute.piccolo" } },
  measures: [restMeasure({}), restMeasure({}), restMeasure({})],
};
const at = (measure: string, part: string) => ({ part, location: { measure, position: { fraction: [0, 1] } } });

const base: Score = {
  mnx: { version: 1 },
  global: { measures: [{ id: "m1" }, { id: "m2" }, { id: "m3" }] },
  parts: [flute],
  layouts: [{ id: "full", content: [{ type: "staff", sources: [{ part: "fl" }] }] }],
};
const doubling: Score = {
  ...base,
  parts: [flute, piccolo],
  performers: [{ parts: ["fl", "picc"], instrumentChanges: [at("m1", "fl"), at("m3", "picc")] }],
};

function setup(score: Score) {
  const store = createDocumentStore();
  store.setState({ score, workingScore: score });
  const onClose = vi.fn();
  const updateScore = vi.fn<(score: Score) => void>();
  render(
    <TooltipPrimitives.Provider>
      <BarInstrumentChangeDialogHost
        open
        store={store}
        selection={selection}
        onClose={onClose}
        updateScore={updateScore}
      />
    </TooltipPrimitives.Provider>,
  );
  return { onClose, updateScore, saved: () => updateScore.mock.calls[0]![0] };
}

const instrumentList = () => within(screen.getByRole("list", { name: "Instruments this player plays" }));

describe("bar change dialog", () => {
  it("switches to an instrument the player already plays", () => {
    const { saved, onClose } = setup(doubling);
    expect(screen.getByText("Flute, bar 2")).toBeTruthy();
    expect(instrumentList().getByRole("button", { name: "Flute" })).toHaveProperty("disabled", true);
    expect(instrumentList().getByText("Playing here")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Remove change" })).toBeNull();

    fireEvent.click(instrumentList().getByRole("button", { name: "Piccolo" }));
    expect(saved().performers?.[0]?.instrumentChanges).toEqual([at("m1", "fl"), at("m2", "picc")]);
    expect(onClose).toHaveBeenCalled();
  });

  it("adds another instrument from the catalog and switches to it", async () => {
    const user = userEvent.setup();
    const { saved } = setup(doubling);
    await user.click(screen.getByRole("button", { name: "Add another instrument" }));
    await user.type(screen.getByPlaceholderText("Search instruments…"), "Alto Flute");
    await user.click(screen.getByRole("button", { name: /^Alto Flute Compatible/ }));
    const score = saved();
    const alto = score.parts.find((part) => part._x?.viritura?.instrumentId === "wind.flutes.flute.alto")!;
    expect(score.performers?.[0]?.parts).toEqual(["fl", "picc", alto.id]);
    expect(score.performers?.[0]?.instrumentChanges).toEqual([at("m1", "fl"), at("m2", alto.id!), at("m3", "picc")]);
  });

  it("makes a single-instrument player a performer when adding an instrument", async () => {
    const user = userEvent.setup();
    const { saved } = setup(base);
    expect(instrumentList().getAllByRole("button")).toHaveLength(1);
    await user.click(screen.getByRole("button", { name: "Add another instrument" }));
    await user.type(screen.getByPlaceholderText("Search instruments…"), "Piccolo");
    await user.click(screen.getByRole("button", { name: /^Piccolo Compatible/ }));
    const score = saved();
    expect(score.parts).toHaveLength(2);
    expect(score.performers).toEqual([
      expect.objectContaining({
        parts: ["fl", score.parts[1]!.id],
        instrumentChanges: [at("m1", "fl"), at("m2", score.parts[1]!.id!)],
      }),
    ]);
  });

  it("removes a change and saves label overrides for an existing change", () => {
    const switched: Score = {
      ...doubling,
      performers: [{ parts: ["fl", "picc"], instrumentChanges: [at("m1", "fl"), at("m2", "picc")] }],
    };
    const removal = setup(switched);
    expect(screen.getByText("Piccolo, bar 2")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Remove change" }));
    expect(removal.saved().performers?.[0]?.instrumentChanges).toBeUndefined();
    cleanup();

    const labels = setup(switched);
    expect(screen.getByRole("button", { name: "Save labels" })).toHaveProperty("disabled", true);
    fireEvent.click(screen.getByRole("button", { name: "Change labels" }));
    fireEvent.change(screen.getByRole("textbox", { name: "Change label text" }), { target: { value: "To piccolo" } });
    fireEvent.click(screen.getByRole("button", { name: "Save labels" }));
    expect(labels.saved().parts[1]?.measures[1]?.condensingLabels).toEqual([
      expect.objectContaining({ slot: "entry", text: "To piccolo" }),
    ]);
  });
});
