import { describe, expect, it } from "vitest";
import { readerHorizontalOffset, readerHorizontalOverflow } from "../readerScroll";

describe("reader scroll axis", () => {
  it("locks horizontal overflow and offsets only for vertical reader scrolling", () => {
    expect(readerHorizontalOverflow("reader-scroll")).toBe("hidden");
    expect(readerHorizontalOffset("reader-scroll", 120)).toBe(0);
    expect(readerHorizontalOverflow("reader-page")).toBe("auto");
    expect(readerHorizontalOffset("reader-page", 120)).toBe(120);
  });
});
