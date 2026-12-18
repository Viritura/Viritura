import { cleanup, render } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import { KitNoteGlyph } from "./KitNoteGlyph";

afterEach(cleanup);

it("keeps the drum-kit staff geometry and opacity", () => {
  const { container } = render(<KitNoteGlyph staffPosition={0} notehead="normal" />);
  const lines = [...container.querySelectorAll("line")].slice(0, 5);
  const y = lines.map((line) => Number(line.getAttribute("y1")));
  expect(y.map((value) => value - y[0]!)).toEqual([0, 5, 10, 15, 20]);
  expect(lines.every((line) => line.getAttribute("stroke-width") === "0.5")).toBe(true);
  expect(lines[0]?.getAttribute("x1")).toBe("-3");
  expect(lines[0]?.getAttribute("opacity")).toBe("0.55");
});
