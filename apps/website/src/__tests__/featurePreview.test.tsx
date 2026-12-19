import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FeaturePreview } from "../FeaturePreview";
import { HeroCarousel } from "../HeroCarousel";

const preview = {
  image: "diff-viewer-preview",
  alt: "Two versions of a score with changed notes highlighted.",
  title: "Visual score comparison",
  caption: "See what changed directly in the music.",
};

function renderPreview(markup: string) {
  return new DOMParser().parseFromString(markup, "text/html").querySelector("figure");
}

describe("feature previews", () => {
  it("renders the screenshot before its caption without turning a static preview into a control", () => {
    const figure = renderPreview(renderToStaticMarkup(<FeaturePreview {...preview} />));

    expect(Array.from(figure?.children ?? [], (element) => element.tagName)).toEqual(["PICTURE", "FIGCAPTION"]);
    expect(figure?.querySelector("picture source[type='image/webp']")?.getAttribute("srcset")).toBe(
      "/diff-viewer-preview.webp",
    );
    expect(figure?.querySelector("picture img")?.getAttribute("src")).toBe("/diff-viewer-preview.png");
    expect(figure?.querySelector("img")?.getAttribute("alt")).toBe(preview.alt);
    expect(figure?.querySelector("img")?.getAttribute("loading")).toBe("lazy");
    expect(figure?.querySelector("figcaption")?.textContent).toContain(preview.caption);
    expect(figure?.querySelector("a, button, [tabindex]")).toBeNull();
  });

  describe("hero carousel interaction", () => {
    let container: HTMLDivElement;
    let root: Root;

    beforeEach(() => {
      vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
      vi.stubGlobal(
        "matchMedia",
        vi.fn(() => ({ matches: true, addEventListener: vi.fn(), removeEventListener: vi.fn() })),
      );
      container = document.createElement("div");
      document.body.append(container);
      root = createRoot(container);
      act(() => root.render(<HeroCarousel />));
    });

    afterEach(() => {
      act(() => root.unmount());
      container.remove();
      vi.useRealTimers();
      vi.unstubAllGlobals();
    });

    function swipe(startX: number, startY: number, endX: number, endY: number, cancelled = false) {
      const viewport = container.querySelector<HTMLElement>(".hero-carousel-viewport")!;
      viewport.setPointerCapture = vi.fn();
      act(() => {
        viewport.dispatchEvent(
          new PointerEvent("pointerdown", {
            bubbles: true,
            isPrimary: true,
            pointerId: 1,
            button: 0,
            clientX: startX,
            clientY: startY,
          }),
        );
        viewport.dispatchEvent(
          new PointerEvent(cancelled ? "pointercancel" : "pointerup", {
            bubbles: true,
            isPrimary: true,
            pointerId: 1,
            clientX: endX,
            clientY: endY,
          }),
        );
      });
    }

    function activeTitle() {
      return container.querySelector(".feature-preview-caption strong")?.textContent;
    }

    it("navigates in both directions and wraps, pausing automatic rotation after a swipe", () => {
      vi.useFakeTimers();
      act(() => container.querySelector<HTMLButtonElement>(".hero-carousel-rotation")!.click());
      expect(container.querySelector(".hero-carousel-rotation")?.getAttribute("aria-label")).toBe("Pause rotation");
      swipe(200, 30, 100, 30);
      expect(activeTitle()).toBe("Revision review");
      expect(container.querySelector(".hero-carousel-frame")?.getAttribute("data-direction")).toBe("forward");
      expect(container.querySelector(".hero-carousel-rotation")?.getAttribute("aria-label")).toBe("Start rotation");
      act(() => vi.advanceTimersByTime(7000));
      expect(activeTitle()).toBe("Revision review");
      swipe(100, 30, 200, 30);
      expect(activeTitle()).toBe("Score and parts");
      swipe(100, 30, 200, 30);
      expect(activeTitle()).toBe("Live score room");
      expect(container.querySelector(".hero-carousel-frame")?.getAttribute("data-direction")).toBe("backward");
      expect(container.querySelector(".hero-carousel-outgoing")?.getAttribute("aria-hidden")).toBe("true");
    });

    it("ignores short, vertical, and cancelled gestures", () => {
      swipe(100, 100, 60, 100);
      swipe(100, 100, 40, 200);
      swipe(100, 100, 0, 100, true);
      expect(activeTitle()).toBe("Score and parts");
    });

    it("navigates with slide controls when reduced motion is enabled", () => {
      const button = container.querySelector<HTMLButtonElement>('[aria-label="Fast note entry"]')!;
      act(() => button.click());
      expect(activeTitle()).toBe("Fast note entry");
      expect(button.getAttribute("aria-pressed")).toBe("true");
      expect(container.querySelector(".hero-carousel-incoming img")?.getAttribute("alt")).toContain("dynamic markings");
    });

    it("uses the forward transition for automatic rotation", () => {
      vi.useFakeTimers();
      act(() => container.querySelector<HTMLButtonElement>(".hero-carousel-rotation")!.click());
      act(() => vi.advanceTimersByTime(6500));
      expect(activeTitle()).toBe("Revision review");
      const frame = container.querySelector(".hero-carousel-frame");
      expect(frame?.getAttribute("data-transition")).toBe("true");
      expect(frame?.getAttribute("data-direction")).toBe("forward");
    });
  });

  it("puts the hero screenshot, linked caption, and labeled controls in the same card", () => {
    const figure = renderPreview(renderToStaticMarkup(<HeroCarousel />));
    const caption = figure?.querySelector("figcaption");

    expect(figure?.querySelector("img")?.getAttribute("fetchpriority")).toBe("high");
    expect(figure?.querySelector("img")?.getAttribute("src")).toBe("/condensing-preview.png");
    const link = caption?.querySelector("a");
    expect(caption?.querySelector("strong")?.textContent).toBe("Score and parts");
    expect(link?.getAttribute("href")).toBe("#parts");
    expect(link?.textContent).toBe("See how score and parts stay in sync");
    const selectors = Array.from(caption?.querySelectorAll(".hero-carousel-slides button") ?? []);
    expect(selectors.map((button) => button.getAttribute("aria-label"))).toEqual([
      "Score and parts",
      "Revision review",
      "Fast note entry",
      "Live score room",
    ]);
    expect(selectors.filter((button) => button.getAttribute("aria-pressed") === "true")).toEqual([selectors[0]]);
    expect(caption?.querySelector("button.hero-carousel-rotation")?.getAttribute("aria-label")).toBe("Start rotation");
  });
});
