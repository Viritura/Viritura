import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { TooltipPrimitives } from "@viritura/ui";
import { afterEach, expect, it, vi } from "vitest";
import { DrumKitDialog } from "./DrumKitDialog";
import { presetToEdits } from "./drumKitOptions";
import { getPercussionPreset } from "./percussionPresets";

vi.mock("./DrumKitStaff", () => ({ DrumKitStaff: () => null }));

afterEach(cleanup);

it("edits and auditions a sample kit, then undoes a preset without saving", async () => {
  const onPreview = vi.fn();
  const onApply = vi.fn();
  const onClose = vi.fn();
  const target = {
    partIndex: 0,
    partName: "Percussion",
    components: presetToEdits(getPercussionPreset("full-drum-kit")!),
  };
  render(<DrumKitDialog open embedded target={target} onPreview={onPreview} onApply={onApply} onClose={onClose} />, {
    wrapper: TooltipPrimitives.Provider,
  });

  const preset = screen.getByRole("combobox", { name: "Percussion preset" });
  expect(preset.textContent).toBe("Full Drum Kit");
  expect(onPreview).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: /^Snare,/ }));
  expect(onPreview).toHaveBeenCalledWith(38, undefined);
  fireEvent.change(screen.getByRole("textbox", { name: "Drum name" }), { target: { value: "Practice Snare" } });

  fireEvent.click(preset);
  fireEvent.click(await screen.findByRole("option", { name: "Minimal (Snare + Bass)" }));
  expect(screen.queryByRole("button", { name: /^Practice Snare,/ })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Undo" }));
  expect(screen.getByRole("button", { name: /^Practice Snare,/ })).toBeTruthy();
  expect(target.components.find((row) => row.id === "snare")?.name).toBe("Snare");
  expect(onApply).not.toHaveBeenCalled();
  expect(onClose).not.toHaveBeenCalled();
});
