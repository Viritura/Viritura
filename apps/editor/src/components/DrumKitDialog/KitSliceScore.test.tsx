import { cleanup, render, screen } from "@testing-library/react";
import type { CSSProperties, ReactNode } from "react";
import { afterEach, expect, it, vi } from "vitest";
import { KitSliceScore } from "./KitSliceScore";

vi.mock("@viritura/score-viewer-react", () => ({
  ScoreView: ({ style, children }: { style: CSSProperties; children: ReactNode }) => (
    <div role="region" aria-label="Score viewport" style={style}>
      {children}
    </div>
  ),
}));

afterEach(cleanup);

it("keeps the score viewport at page size while the preview is cropped", () => {
  const cropStyle: CSSProperties = { position: "absolute", top: -34, left: -20 };
  const { rerender } = render(
    <KitSliceScore mnx={{}} pageWidth={400} style={cropStyle}>
      Preview
    </KitSliceScore>,
  );
  const viewport = screen.getByRole("region", { name: "Score viewport" });
  expect(viewport.style.width).toBe("400px");
  expect(parseFloat(viewport.style.height)).toBeCloseTo((400 * 297) / 210);
  expect(viewport.style.top).toBe("-34px");
  expect(viewport.style.left).toBe("-20px");

  rerender(
    <KitSliceScore mnx={{}} pageWidth={800} style={cropStyle}>
      Preview
    </KitSliceScore>,
  );
  expect(viewport.style.width).toBe("800px");
  expect(parseFloat(viewport.style.height)).toBeCloseTo((800 * 297) / 210);
});
