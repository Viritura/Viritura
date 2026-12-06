import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { pitchToMidi } from "@viritura/core";
import { TooltipPrimitives } from "@viritura/ui";
import { afterEach, expect, it, vi } from "vitest";
import { getStringTuningPreset } from "../../score/tablature";
import { StringBoard } from "./StringBoard";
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

it("strums every string crossed while the pointer is held on the neck", () => {
  const strings = getStringTuningPreset("guitar-standard")!.strings;
  const onPreview = vi.fn();
  render(
    <TooltipPrimitives.Provider>
      <StringBoard strings={strings} onRetune={vi.fn()} onRemove={vi.fn()} onPreview={onPreview} />
    </TooltipPrimitives.Provider>,
  );
  const board = screen.getByRole("list", { name: "Strings, highest first" });
  Array.from(board.children).forEach((row, i) => {
    vi.spyOn(row, "getBoundingClientRect").mockReturnValue({ top: i * 10, bottom: i * 10 + 10 } as DOMRect);
  });
  const necks = board.querySelectorAll("[data-string-index]");

  fireEvent.pointerDown(necks[5], { button: 0, pointerId: 1, clientY: 55 });
  fireEvent.pointerMove(board, { pointerId: 1, clientY: 21 });
  fireEvent.pointerUp(board, { pointerId: 1 });
  fireEvent.pointerMove(board, { pointerId: 1, clientY: 5 });

  const pitches = strings.map((pitch) => pitchToMidi(pitch));
  expect(onPreview.mock.calls.map(([midi]) => midi)).toEqual([pitches[5], pitches[4], pitches[3], pitches[2]]);
});
