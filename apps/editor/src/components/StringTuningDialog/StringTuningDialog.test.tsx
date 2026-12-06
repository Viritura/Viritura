import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { TooltipPrimitives } from "@viritura/ui";
import { afterEach, expect, it, vi } from "vitest";
import { getStringTuningPreset } from "../../score/tablature";
import { StringTuningDialog } from "./StringTuningDialog";

afterEach(cleanup);

it("edits a tuning without offering whole-part removal in the dialog", () => {
  const strings = getStringTuningPreset("guitar-standard")!.strings;
  const onApply = vi.fn();
  render(
    <TooltipPrimitives.Provider>
      <StringTuningDialog
        open
        onClose={vi.fn()}
        target={{ partName: "Guitar", instrumentId: "pluck.guitar", strings }}
        onApply={onApply}
      />
    </TooltipPrimitives.Provider>,
  );

  expect(screen.queryByRole("button", { name: "Remove tuning" })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Apply" }));
  expect(onApply).toHaveBeenCalledExactlyOnceWith({ strings, assignStrings: true });
});
