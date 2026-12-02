// @vitest-environment happy-dom
import { cleanup, render } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import { KitNoteGlyph } from "../DrumKitDialog/KitNoteGlyph";
import { BarlineGlyph, ClefGlyph, KeySigGlyph } from "../palette/GlyphRenderers";
import { SMUFL } from "../palette";

afterEach(cleanup);

it("keeps the palette and drum-kit staff geometry and opacity", () => {
  const { container } = render(
    <>
      <BarlineGlyph glyph="x" />
      <ClefGlyph sign="G" staffPosition={0} />
      <KeySigGlyph fifths={0} />
      <KitNoteGlyph staffPosition={0} notehead="normal" />
    </>,
  );
  const svgs = container.querySelectorAll("svg");
  expect(svgs).toHaveLength(4);
  for (const svg of svgs) {
    const lines = [...svg.querySelectorAll("line")].slice(0, 5);
    expect(lines).toHaveLength(5);
    const y = lines.map((line) => Number(line.getAttribute("y1")));
    expect(y.map((value) => value - y[0]!)).toEqual([0, 5, 10, 15, 20]);
    expect(lines.every((line) => line.getAttribute("stroke-width") === "0.5")).toBe(true);
  }
  expect(svgs[0]!.querySelector("line")?.getAttribute("x1")).toBe("-200");
  expect(svgs[3]!.querySelector("line")?.getAttribute("x1")).toBe("-3");
  expect(svgs[3]!.querySelector("line")?.getAttribute("opacity")).toBe("0.55");
  expect(svgs[0]!.querySelector("line")?.hasAttribute("opacity")).toBe(false);
});

it.each([
  ["G", -2, SMUFL.gClef15mb],
  ["G", 1, SMUFL.gClef8va],
  ["F", -1, SMUFL.fClef8vb],
  ["F", 2, SMUFL.fClef15ma],
  ["C", -1, SMUFL.cClef8vb],
  ["other", 0, SMUFL.cClef],
] as const)("renders the %s clef at octave %s", (sign, octave, glyph) => {
  const { container } = render(<ClefGlyph sign={sign} staffPosition={0} octave={octave} />);
  expect(container.querySelector("text")?.textContent).toBe(glyph);
});
