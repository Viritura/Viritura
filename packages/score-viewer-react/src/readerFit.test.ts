import { describe, expect, it } from "vitest";
import { defaultReaderFitMode, initialReaderFitMode, readerFitModeAfterViewChange } from "./readerFit";

describe("reader fit mode", () => {
  it("fits reader pages and spreads to the page, and continuous scroll to width", () => {
    expect(initialReaderFitMode("reader-page", undefined)).toBe("page");
    expect(initialReaderFitMode("reader-scroll", undefined)).toBe("width");
    expect(initialReaderFitMode("reader-page", "none")).toBe("none");
    expect(defaultReaderFitMode("reader-page")).toBe("page");
    expect(defaultReaderFitMode("reader-spread")).toBe("page");
    expect(defaultReaderFitMode("reader-scroll")).toBe("width");
    expect(defaultReaderFitMode("page")).toBeUndefined();
  });

  it("keeps automatic fitting aligned with the reader mode", () => {
    expect(readerFitModeAfterViewChange("reader-page", "reader-spread", "page")).toBe("page");
    expect(readerFitModeAfterViewChange("reader-page", "reader-scroll", "page")).toBe("width");
    expect(readerFitModeAfterViewChange("page", "reader-page", "none")).toBe("page");
  });

  it("does not replace a user-selected fit mode", () => {
    expect(readerFitModeAfterViewChange("reader-page", "reader-spread", "height")).toBeUndefined();
  });
});
