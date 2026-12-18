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

  it("prioritizes the hero screenshot and links its caption to the matching section", () => {
    const markup = renderToStaticMarkup(<HeroCarousel />);
    const figure = renderPreview(markup);

    expect(figure?.querySelector("img")?.getAttribute("fetchpriority")).toBe("high");
    expect(figure?.querySelector("img")?.getAttribute("src")).toBe("/condensing-preview.png");
    const link = figure?.querySelector("figcaption a");
    expect(link?.getAttribute("href")).toBe("#parts");
    expect(link?.textContent).toBe("See how score and parts stay in sync");
    expect(figure?.querySelector("figcaption")?.textContent).toBe(link?.textContent);
    const page = new DOMParser().parseFromString(markup, "text/html");
    const controls = Array.from(page.querySelectorAll(".hero-carousel-slides button"));
    expect(controls.map((button) => button.textContent)).toEqual(["Condensing", "Review", "Note Entry", "Live Rooms"]);
    expect(controls.filter((button) => button.getAttribute("aria-pressed") === "true")).toEqual([controls[0]]);
    expect(page.querySelector("button.hero-carousel-rotation")?.getAttribute("aria-label")).toBe("Start rotation");
  });
});
