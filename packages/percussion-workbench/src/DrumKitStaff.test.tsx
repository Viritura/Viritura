import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, expect, it, vi } from "vitest";
import { DrumKitStaff } from "./DrumKitStaff";

vi.mock("@viritura/score-viewer-react", () => ({
  useScoreView: () => ({ zoom: 1, pagePositions: [{ x: 0, y: 0, width: 400, height: 600 }] }),
}));

vi.mock("./KitSliceScore", () => ({
  KitSliceScore: ({ children }: { children: ReactNode }) => <>{children}</>,
}));

vi.mock("./kitSliceCrop", () => ({
  useKitSliceCrop: () => ({ crop: null, onContentBounds: vi.fn() }),
  useKitSliceContent: () => ({
    staff: { y: 40, spatium: 10 },
    index: null,
    eventBoxes: [{ id: "p0/m0/s0/snare", x: 80, y: 50, width: 12, height: 12 }],
  }),
}));

afterEach(cleanup);

function harness() {
  const onAdd = vi.fn();
  const onSelect = vi.fn();
  render(
    <DrumKitStaff
      rows={[{ id: "snare", name: "Snare", staffPosition: 1, notehead: "normal", midiKey: 38, drumKit: undefined }]}
      selectedId={null}
      onAdd={onAdd}
      onSelect={onSelect}
    />,
  );
  const staff = screen.getByRole("application", { name: /Percussion-map staff/ });
  const captured = new Set<number>();
  staff.setPointerCapture = vi.fn((id: number) => captured.add(id));
  staff.hasPointerCapture = vi.fn((id: number) => captured.has(id));
  staff.releasePointerCapture = vi.fn((id: number) => captured.delete(id));
  return { staff, onAdd, onSelect };
}

it("selects clicked noteheads and adds sounds only when clicking empty staff", () => {
  const { staff, onAdd, onSelect } = harness();
  const note = { pointerId: 1, button: 0, clientX: 86, clientY: 56 };
  fireEvent.pointerDown(staff, note);
  fireEvent.pointerUp(staff, note);
  expect(onSelect).toHaveBeenCalledWith("snare");
  expect(onAdd).not.toHaveBeenCalled();

  const empty = { pointerId: 1, button: 0, clientX: 160, clientY: 60 };
  fireEvent.pointerDown(staff, empty);
  fireEvent.pointerUp(staff, empty);
  expect(onAdd).toHaveBeenCalledWith(0);
});

it.each([86, 160])("ignores a swipe starting at x=%i, even if it returns to its starting point", (clientX) => {
  const { staff, onAdd, onSelect } = harness();
  const start = { pointerId: 1, button: 0, clientX, clientY: 56 };
  fireEvent.pointerDown(staff, start);
  fireEvent.pointerMove(staff, { ...start, clientY: 40 });
  fireEvent.pointerMove(staff, start);
  fireEvent.pointerUp(staff, start);
  expect(onAdd).not.toHaveBeenCalled();
  expect(onSelect).not.toHaveBeenCalled();
  expect(staff.releasePointerCapture).toHaveBeenCalledWith(1);
});

it("ignores a cancelled gesture without preventing the next click", () => {
  const { staff, onSelect } = harness();
  const note = { pointerId: 1, button: 0, clientX: 86, clientY: 56 };
  fireEvent.pointerDown(staff, note);
  fireEvent.pointerCancel(staff, note);
  fireEvent.pointerUp(staff, note);
  expect(onSelect).not.toHaveBeenCalled();

  fireEvent.pointerDown(staff, note);
  fireEvent.pointerUp(staff, note);
  expect(onSelect).toHaveBeenCalledOnce();
});
