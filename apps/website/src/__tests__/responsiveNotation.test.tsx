import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { ResponsiveNotation } from "../responsiveNotation";

it("switches the same horn part to each tablet layout and wipes between print and reflow", () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const container = document.body.appendChild(document.createElement("div"));
  const root = createRoot(container);
  try {
    act(() => root.render(<ResponsiveNotation />));
    const inputs = [...container.querySelectorAll<HTMLInputElement>("input[type=radio]")];
    const reflow = () => container.querySelector<HTMLImageElement>(".responsive-notation-reflow")!;
    const printPages = () =>
      [...container.querySelectorAll(".responsive-notation-print img")].map((img) => img.getAttribute("src"));
    const part = reflow().alt;
    const pages = printPages();
    expect(part).toContain("Horn in E-flat 1");
    expect(pages[0]).toBe("/responsive-notation/print-1.png");
    const openingBreaks = new Set<string>();

    for (const [index, id] of ["ipad-mini", "ipad-air", "ipad-pro", "ipad-mini"].entries()) {
      act(() => inputs[index % inputs.length]?.click());
      expect(inputs.filter((input) => input.checked)).toEqual([inputs[index % inputs.length]]);
      expect(reflow().getAttribute("src")).toBe(`/responsive-notation/${id}.svg`);
      expect(reflow().alt).toBe(part);
      expect(printPages()).toEqual(pages);
      const breaks = container.querySelector('[role="status"]')?.textContent?.split("lines end at ")[1];
      expect(breaks).toMatch(/measures \d+, \d+, and \d+\./);
      openingBreaks.add(breaks!);
    }
    expect(openingBreaks.size).toBe(3);

    const slider = container.querySelector<HTMLInputElement>("input[type=range]")!;
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
    act(() => {
      setter.call(slider, "0");
      slider.dispatchEvent(new Event("input", { bubbles: true }));
    });
    expect(reflow().style.clipPath).toBe("inset(0 0 0 100%)");
    expect(slider.getAttribute("aria-valuetext")).toBe("100% printed page, 0% reflowed");
  } finally {
    act(() => root.unmount());
    container.remove();
    vi.unstubAllGlobals();
  }
});
