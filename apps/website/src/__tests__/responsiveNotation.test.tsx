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

    for (const [index, id] of ["galaxy-tab-s11", "surface-pro", "ipad-pro", "galaxy-tab-s11"].entries()) {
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

    const divider = container.querySelector<HTMLElement>('[role="slider"]')!;
    const press = (key: string) =>
      act(() => divider.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true })));
    const clipEdge = () => reflow().style.clipPath.match(/inset\(0(?:px)? 0(?:px)? 0(?:px)? (\d+)px\)/)?.[1];
    press("End");
    expect(divider.getAttribute("aria-valuetext")).toBe("100% printed page, 0% reflowed");
    expect(`${clipEdge()}px`).toBe(divider.style.left);
    press("ArrowLeft");
    expect(divider.getAttribute("aria-valuenow")).toBe("95");
    expect(`${clipEdge()}px`).toBe(divider.style.left);
  } finally {
    act(() => root.unmount());
    container.remove();
    vi.unstubAllGlobals();
  }
});

it("engraves the horn part live at a custom staff size", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const layoutCalls: { pageWidth: number; spatium?: number }[] = [];
  vi.doMock("@viritura/score-engine", () => ({
    loadEngine: () =>
      Promise.resolve({
        layout: (_mnx: string, options: { pageWidth: number; spatium?: number }) => {
          layoutCalls.push(options);
          return {};
        },
        measures: () => [0, 1, 2, 3, 4, 5, 6, 7].map((index) => ({ index, systemIndex: Math.floor(index / 2) })),
        toSvg: () => Promise.resolve("<svg/>"),
      }),
  }));
  vi.stubGlobal(
    "fetch",
    vi.fn(() => Promise.resolve(new Response("{}"))),
  );
  URL.createObjectURL = vi.fn(() => "blob:reflow");
  URL.revokeObjectURL = vi.fn();
  vi.useFakeTimers();
  const { ResponsiveNotation: Live } = await import("../responsiveNotation");
  const container = document.body.appendChild(document.createElement("div"));
  const root = createRoot(container);
  try {
    act(() => root.render(<Live />));
    const staff = container.querySelector<HTMLInputElement>("#responsive-notation-staff")!;
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
    act(() => {
      setter.call(staff, "7");
      staff.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(200);
    });
    await vi.waitFor(() =>
      expect(container.querySelector(".responsive-notation-reflow")?.getAttribute("src")).toBe("blob:reflow"),
    );
    expect(layoutCalls[layoutCalls.length - 1]?.spatium).toBeCloseTo((7 / 4) * (96 / 25.4));
    expect(container.querySelector('[role="status"]')?.textContent).toContain(
      "Reflowed at 7.0 mm, the first three lines end at measures 2, 4, and 6.",
    );
  } finally {
    act(() => root.unmount());
    container.remove();
    vi.useRealTimers();
    vi.doUnmock("@viritura/score-engine");
    vi.unstubAllGlobals();
  }
});
