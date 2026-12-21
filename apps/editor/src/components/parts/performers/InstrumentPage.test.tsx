import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Part } from "@viritura/core";
import { TooltipPrimitives } from "@viritura/ui";
import { InstrumentPage } from "./InstrumentPage";
import type { PartUpdate } from "../roster/transposition";

afterEach(cleanup);

const PICCOLO: Part = {
  id: "picc",
  name: "Piccolo",
  measures: [],
  transposition: { interval: { halfSteps: -12, staffDistance: -7 }, prefersWrittenPitches: true },
  _x: { viritura: { instrumentId: "wind.flutes.flute.piccolo" } },
};

function page(part: Part, onUpdate?: (partId: string, updates: PartUpdate) => void, switches = false) {
  return (
    <TooltipPrimitives.Provider>
      <InstrumentPage part={part} switches={switches} kitRows={null} onUpdate={onUpdate} onChangeInstrument={vi.fn()} />
    </TooltipPrimitives.Provider>
  );
}

async function openMore(user: ReturnType<typeof userEvent.setup>) {
  await user.click(screen.getByRole("button", { name: "More" }));
}

describe("Performers instrument page", () => {
  it("shows the instrument type with a Replace button instead of a duplicate header", () => {
    const onChangeInstrument = vi.fn();
    render(
      <TooltipPrimitives.Provider>
        <InstrumentPage part={PICCOLO} switches={false} kitRows={null} onChangeInstrument={onChangeInstrument} />
      </TooltipPrimitives.Provider>,
    );
    fireEvent.click(screen.getByRole("button", { name: "Replace" }));
    expect(onChangeInstrument).toHaveBeenCalledWith("picc");
  });

  it("summarizes transposition and tuning, editing it in place", () => {
    render(page(PICCOLO, vi.fn()));
    expect(screen.getByText("Sounds an octave higher, shown at written pitch")).toBeTruthy();
    expect(screen.queryByRole("combobox", { name: "Sounding pitch" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Edit" }));
    expect(screen.getByRole("combobox", { name: "Sounding pitch" }).textContent).toBe("C");
    expect((screen.getByRole("spinbutton", { name: "Sounding octave" }) as HTMLInputElement).value).toBe("5");
    expect(screen.getByRole("button", { name: "Done" }).getAttribute("aria-expanded")).toBe("true");
  });

  it("keeps chord symbols and key in name under More", async () => {
    const onUpdate = vi.fn();
    const user = userEvent.setup();
    render(page({ ...PICCOLO, chordSymbolVisibility: "show" }, onUpdate));
    expect(screen.queryByRole("combobox", { name: "Chord symbols" })).toBeNull();
    await openMore(user);
    expect(screen.getByRole("combobox", { name: "Chord symbols" }).textContent).toBe("Show");
    await user.click(screen.getByRole("combobox", { name: "Key in name" }));
    await user.click(screen.getByRole("option", { name: "Hide", exact: true }));
    expect(onUpdate).toHaveBeenCalledExactlyOnceWith("picc", { transpositionInName: "hide" });
  });

  it("omits key in name for percussion", async () => {
    const user = userEvent.setup();
    render(page({ ...PICCOLO, kit: { snare: { name: "Snare" } } }, vi.fn()));
    await openMore(user);
    expect(screen.queryByRole("combobox", { name: "Key in name" })).toBeNull();
    expect(screen.getByText("Percussion map")).toBeTruthy();
  });

  it("stores change label text for every change to this instrument when the player switches", () => {
    const onUpdate = vi.fn();
    const { rerender } = render(page(PICCOLO, onUpdate));
    expect(screen.queryByRole("textbox", { name: "Change label text" })).toBeNull();
    rerender(page(PICCOLO, onUpdate, true));
    const label = screen.getByRole("textbox", { name: "Change label text" });
    fireEvent.change(label, { target: { value: "Muta in Picc." } });
    fireEvent.blur(label);
    expect(onUpdate).toHaveBeenCalledWith("picc", { changeLabelText: "Muta in Picc." });
    rerender(page({ ...PICCOLO, changeReminderText: "To Picc." }, onUpdate, true));
    const reminder = screen.getByRole("textbox", { name: "Reminder text" });
    fireEvent.change(reminder, { target: { value: " " } });
    fireEvent.blur(reminder);
    expect(onUpdate).toHaveBeenLastCalledWith("picc", { changeReminderText: undefined });
  });
});
