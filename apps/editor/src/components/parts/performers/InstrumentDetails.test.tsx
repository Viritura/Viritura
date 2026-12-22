import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Part } from "@viritura/core";
import { TooltipPrimitives } from "@viritura/ui";
import { InstrumentDetails } from "./InstrumentDetails";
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
      <InstrumentDetails
        part={part}
        switches={switches}
        kitRows={null}
        onUpdate={onUpdate}
        onChangeInstrument={vi.fn()}
      />
    </TooltipPrimitives.Provider>
  );
}

describe("Performers instrument settings", () => {
  it("shows the instrument type with a Replace button instead of a duplicate header", () => {
    const onChangeInstrument = vi.fn();
    render(
      <TooltipPrimitives.Provider>
        <InstrumentDetails part={PICCOLO} switches={false} kitRows={null} onChangeInstrument={onChangeInstrument} />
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

  it("shows chord symbols and key in name without another expansion", async () => {
    const onUpdate = vi.fn();
    const user = userEvent.setup();
    render(page({ ...PICCOLO, chordSymbolVisibility: "show" }, onUpdate));
    expect(screen.getByRole("combobox", { name: "Chord symbols" }).textContent).toBe("Show");
    await user.click(screen.getByRole("combobox", { name: "Key in name" }));
    await user.click(screen.getByRole("option", { name: "Hide", exact: true }));
    expect(onUpdate).toHaveBeenCalledExactlyOnceWith("picc", { transpositionInName: "hide" });
  });

  it("shows chord symbols but omits key in name for percussion", () => {
    render(page({ ...PICCOLO, kit: { snare: { name: "Snare" } } }, vi.fn()));
    expect(screen.getByRole("combobox", { name: "Chord symbols" })).toBeTruthy();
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
