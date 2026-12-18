import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { FeaturePreview } from "../FeaturePreview";
import { HeroSection } from "../HeroSection";

const preview = {
  src: "/diff-viewer-preview.png",
  alt: "Two versions of a score with changed notes highlighted.",
  width: 602,
  height: 282,
  title: "Visual score comparison",
  caption: "See what changed directly in the music.",
};

function renderPreview(markup: string) {
  return new DOMParser().parseFromString(markup, "text/html").querySelector("figure");
}

describe("feature previews", () => {
  it("renders the screenshot before its caption without turning a static preview into a control", () => {
    const figure = renderPreview(renderToStaticMarkup(<FeaturePreview {...preview} />));

    expect(Array.from(figure?.children ?? [], (element) => element.tagName)).toEqual(["IMG", "FIGCAPTION"]);
    expect(figure?.querySelector("img")?.getAttribute("alt")).toBe(preview.alt);
    expect(figure?.querySelector("img")?.getAttribute("loading")).toBe("lazy");
    expect(figure?.querySelector("figcaption")?.textContent).toContain(preview.caption);
    expect(figure?.querySelector("a, button, [tabindex]")).toBeNull();
  });

  it("prioritizes the hero screenshot and links its caption to the matching section", () => {
    const figure = renderPreview(
      renderToStaticMarkup(
        <HeroSection links={{ app: "/editor", docs: "/docs", developers: "/developers", github: "/github" }} />,
      ),
    );

    expect(figure?.querySelector("img")?.getAttribute("fetchpriority")).toBe("high");
    const link = figure?.querySelector("figcaption a");
    expect(link?.getAttribute("href")).toBe("#review");
    expect(link?.textContent).toBe("See what changed in the score");
    expect(figure?.querySelector("figcaption")?.textContent).toBe(link?.textContent);
  });
});
