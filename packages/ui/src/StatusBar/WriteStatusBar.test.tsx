import * as RadixTooltip from "@radix-ui/react-tooltip";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { WriteStatusBar, type WriteStatusBarProps } from "./WriteStatusBar";

const BASE: WriteStatusBarProps = {
  zoom: 1,
  zoomLabel: "100%",
  minZoom: 0.25,
  maxZoom: 4,
  onZoomChange: () => undefined,
  onResetZoom: () => undefined,
  onResponsiveChange: () => undefined,
  viewSettings: <span data-testid="view-settings" />,
};

function render(props: Partial<WriteStatusBarProps>): string {
  return renderToStaticMarkup(
    <RadixTooltip.Provider>
      <WriteStatusBar {...BASE} {...props} />
    </RadixTooltip.Provider>,
  );
}

describe("WriteStatusBar Responsive mode", () => {
  it("replaces paper modes and normal zoom controls with reader settings", () => {
    const props = { onViewModeChange: () => undefined, onZoomToFit: () => undefined };
    const off = render({ ...props, responsive: false });
    expect(off).toContain('aria-label="View mode"');
    expect(off).toContain('aria-label="Zoom slider"');
    expect(off).toContain('aria-label="Zoom to fit"');
    const on = render({ ...props, responsive: true });
    expect(on).not.toContain('aria-label="View mode"');
    expect(on).not.toContain('aria-label="Zoom slider"');
    expect(on).not.toContain('aria-label="Zoom to fit"');
    expect(on).toContain("view-settings");
  });

  it("shows the view settings only while Responsive mode is on", () => {
    const off = render({ responsive: false });
    expect(off).toContain('aria-pressed="false"');
    expect(off).not.toContain("view-settings");

    const on = render({ responsive: true });
    expect(on).toContain('aria-pressed="true"');
    expect(on).toContain("view-settings");
  });
});
