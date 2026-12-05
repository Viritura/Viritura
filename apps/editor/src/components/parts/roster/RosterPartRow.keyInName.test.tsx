import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Part } from "@viritura/core";
import { TooltipPrimitives } from "@viritura/ui";
import { RosterPartRow } from "./RosterPartRow";
import type { PartUpdate } from "./transposition";

afterEach(cleanup);

const PART: Part = {
  id: "trumpet",
  name: "Trumpet",
  measures: [],
  _x: { viritura: { instrumentId: "brass.trumpet.c" } },
};

function row(part: Part, onUpdate?: (partId: string, updates: PartUpdate) => void) {
  return (
    <TooltipPrimitives.Provider>
      <RosterPartRow part={part} expanded canRemove={false} onToggle={() => {}} onUpdate={onUpdate} />
    </TooltipPrimitives.Provider>
  );
}

describe("roster key-in-name policy", () => {
  it.each([
    [undefined, "Automatic"],
    ["show", "Show"],
    ["hide", "Hide"],
  ] as const)("displays the %s policy", (transpositionInName, label) => {
    render(row({ ...PART, transpositionInName }, vi.fn()));
    expect(screen.getByRole("combobox", { name: "Key in name" }).textContent).toBe(label);
  });

  it("updates the part policy", async () => {
    const onUpdate = vi.fn();
    const user = userEvent.setup();
    render(row(PART, onUpdate));
    await user.click(screen.getByRole("combobox", { name: "Key in name" }));
    await user.click(screen.getByRole("option", { name: "Hide", exact: true }));
    expect(onUpdate).toHaveBeenCalledExactlyOnceWith("trumpet", { transpositionInName: "hide" });
  });

  it("is absent for percussion parts", () => {
    render(row({ ...PART, kit: { snare: { name: "Snare" } } }, vi.fn()));
    expect(screen.queryByRole("combobox", { name: "Key in name" })).toBeNull();
  });
});
