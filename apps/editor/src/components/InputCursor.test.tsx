import { cleanup, fireEvent, render } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import type { DisplayList, StaffInfo } from "@viritura/renderer";
import { useNoteInputStore } from "../store/noteInputStore";
import { InputCursor } from "./InputCursor";

const detect = vi.hoisted(() => vi.fn<(list: DisplayList, viewMode: string) => StaffInfo[]>(() => []));
vi.mock("@viritura/renderer", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@viritura/renderer")>()),
  detectStavesForViewMode: detect,
}));
vi.mock("./useGlyphWarmup", () => ({ useGlyphWarmup: vi.fn() }));

afterEach(() => {
  cleanup();
  useNoteInputStore.setState({ active: false });
  vi.restoreAllMocks();
  detect.mockReset();
});

it("detects staves only while note input is active, including activation on the current frame", () => {
  detect.mockReturnValue([]);
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
  useNoteInputStore.setState({ active: false });
  const list: DisplayList = { commands: [], width: 800, height: 1000 };
  const props = { displayList: list, scrollX: 0, scrollY: 0, zoom: 1, spatialIndex: null, score: null };
  const { rerender } = render(<InputCursor {...props} />);
  expect(detect).not.toHaveBeenCalled();
  useNoteInputStore.setState({ active: true });
  rerender(<InputCursor {...props} />);
  expect(detect).toHaveBeenCalledWith(list, "horizon");
  detect.mockClear();
  useNoteInputStore.setState({ active: false });
  rerender(<InputCursor {...props} displayList={{ ...list }} />);
  expect(detect).not.toHaveBeenCalled();
});

it("hits the newly painted staff before the overlay receives updated React props", () => {
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
  useNoteInputStore.setState({ active: true });
  const before: DisplayList = { commands: [], width: 800, height: 1000 };
  const after: DisplayList = { ...before };
  const beforeStaff: StaffInfo = { x: 50, xEnd: 700, y: 100, spatium: 12, height: 48, index: 0 };
  const afterStaff: StaffInfo = { ...beforeStaff, y: 200 };
  detect.mockImplementation((list) => [list === before ? beforeStaff : afterStaff]);
  const displayListRef = { current: before };
  const onClick = vi.fn();
  const { container } = render(
    <InputCursor
      displayList={before}
      displayListRef={displayListRef}
      scrollX={0}
      scrollY={0}
      zoom={1}
      spatialIndex={null}
      score={null}
      onClick={onClick}
    />,
  );
  displayListRef.current = after;
  fireEvent.click(container.querySelector("canvas")!, { clientX: 200, clientY: 224 });
  expect(onClick).toHaveBeenCalledWith(expect.objectContaining({ staff: afterStaff, scoreX: 200, scoreY: 224 }));
  expect(detect).toHaveBeenCalledWith(after, "horizon");
});
