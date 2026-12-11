import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ScoreViewer } from "./ScoreViewer";
import { ScoreViewerControls } from "./ScoreViewerControls";

describe("ScoreViewer fit defaults", () => {
  it("uses the controlled reader mode when choosing the initial fit mode", () => {
    const markup = renderToStaticMarkup(createElement(ScoreViewer, { mnx: "{}", viewMode: "reader-scroll" }));

    expect(markup).toContain('title="Fit width" aria-label="Fit width" aria-pressed="true"');
  });
});

describe("ScoreViewerControls reader settings", () => {
  it("keeps navigation visible but disabled in reader spreads and exposes cover policy", () => {
    const markup = renderToStaticMarkup(
      createElement(ScoreViewerControls, {
        viewMode: "reader-spread",
        onViewModeChange: () => undefined,
        zoom: 1,
        onZoomChange: () => undefined,
        fitMode: "none",
        onFitModeChange: () => undefined,
        coverPage: "auto",
        onCoverPageChange: () => undefined,
        controls: { viewMode: false, zoom: false, fit: false },
      }),
    );

    expect(markup).toContain('role="group" aria-label="Reader navigation" aria-disabled="true"');
    expect(markup).toContain('aria-label="Reader cover page"');
    expect((markup.match(/disabled=""/g) ?? []).length).toBe(2);
  });

  it("does not re-enable vertical scroll through the view-mode switcher in a spread", () => {
    const markup = renderToStaticMarkup(
      createElement(ScoreViewerControls, {
        viewMode: "reader-spread",
        onViewModeChange: () => undefined,
        availableViewModes: ["reader-scroll"],
        zoom: 1,
        onZoomChange: () => undefined,
        fitMode: "none",
        onFitModeChange: () => undefined,
        controls: { zoom: false, fit: false, readerSettings: false },
      }),
    );

    expect(markup).toContain('title="Vertical scroll" aria-label="Vertical scroll" aria-pressed="false" disabled=""');
  });
});
