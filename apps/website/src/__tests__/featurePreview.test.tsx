import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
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
