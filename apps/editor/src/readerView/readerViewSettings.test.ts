import { describe, expect, it } from "vitest";
import { DEFAULT_PAGE_SETUP } from "@viritura/core";
import { applyReaderView, parseReaderViewSettings } from "./readerViewSettings";

const AREA = { widthMm: 300, heightMm: 180 };

describe("applyReaderView", () => {
  it("leaves the publisher layout alone outside Responsive mode", () => {
    expect(applyReaderView(DEFAULT_PAGE_SETUP, { responsive: false }, "page", AREA)).toBeUndefined();
    expect(applyReaderView(DEFAULT_PAGE_SETUP, { responsive: false, staffSizeMm: 6 }, "page", AREA)).toBeUndefined();
  });

  it("sizes one page to the area in page view and two in spreads", () => {
    const page = applyReaderView(DEFAULT_PAGE_SETUP, { responsive: true }, "page", AREA)!;
    expect(page).toMatchObject({ width: 300, height: 180, orientation: "landscape" });
    expect(page.margins).toEqual({ top: 9, right: 9, bottom: 9, left: 9 });

    const spread = applyReaderView(DEFAULT_PAGE_SETUP, { responsive: true }, "spread-h", AREA)!;
    expect(spread).toMatchObject({ width: 150, height: 180, orientation: "portrait" });
  });

  it("keeps the publisher page in Horizon and before the area is measured", () => {
    const settings = { responsive: true, staffSizeMm: 6 };
    for (const [mode, area] of [
      ["horizon", AREA],
      ["page", null],
    ] as const) {
      const result = applyReaderView(DEFAULT_PAGE_SETUP, settings, mode, area)!;
      expect(result.width).toBe(DEFAULT_PAGE_SETUP.width);
      expect(result.spatiumMm).toBe(1.5);
    }
  });

  it("carries spacing overrides in staff spaces", () => {
    const result = applyReaderView(DEFAULT_PAGE_SETUP, { responsive: true, noteSpacing: 4.5 }, "page", null);
    expect(result?.spacing).toEqual({ quarterNote: 4.5 });
  });
});

describe("parseReaderViewSettings", () => {
  it("drops malformed and out-of-range persisted values", () => {
    expect(
      parseReaderViewSettings({ responsive: "yes", staffSizeMm: 99, systemSpacing: Number.NaN, noteSpacing: 5 }),
    ).toEqual({ responsive: false, noteSpacing: 5 });
    expect(parseReaderViewSettings(null)).toEqual({ responsive: false });
  });
});
