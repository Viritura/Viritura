import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { ResponsiveNotation } from "../responsiveNotation";

it("switches the same horn part to each tablet layout and back", () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const container = document.body.appendChild(document.createElement("div"));
  const root = createRoot(container);
  try {
    act(() => root.render(<ResponsiveNotation />));
    const inputs = [...container.querySelectorAll<HTMLInputElement>("input[type=radio]")];
    const part = container.querySelector("img")?.alt;
    expect(part).toContain("Horn in E-flat 1");
    const openingBreaks = new Set<string>();

    for (const [index, id] of ["ipad-mini", "ipad-air", "galaxy-tab", "ipad-mini"].entries()) {
      act(() => inputs[index % inputs.length]?.click());
      expect(inputs.filter((input) => input.checked)).toEqual([inputs[index % inputs.length]]);
      expect(container.querySelector("img")?.getAttribute("src")).toBe(`/responsive-notation/${id}.svg`);
      expect(container.querySelector("img")?.alt).toBe(part);
      const breaks = container.querySelector('[role="status"]')?.textContent?.split(": ")[1];
      expect(breaks).toMatch(/measures \d+, \d+, and \d+\./);
      openingBreaks.add(breaks!);
    }

    expect(openingBreaks.size).toBe(3);
  } finally {
    act(() => root.unmount());
    container.remove();
    vi.unstubAllGlobals();
  }
});
