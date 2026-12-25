import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, within } from "@testing-library/react";
import { TooltipPrimitives } from "@viritura/ui";
import { ScoreReviewDialog } from "./ScoreReviewDialog";

vi.mock("../../hooks/useDiffEngine", () => ({
  useDiffEngine: () => ({ wasmReady: false, viewport: { zoom: 1 }, setZoom: vi.fn(), fitToRegion: vi.fn() }),
}));

const current = { mnx: { version: 1 }, global: { measures: [{}, {}, {}] }, parts: [] };
const proposed = structuredClone(current) as typeof current & {
  global: { measures: Record<string, unknown>[] };
};
proposed.global.measures[1] = { time: { count: 3, unit: 4 } };

function renderDialog(acceptDisabledReason?: string) {
  render(
    <TooltipPrimitives.Provider>
      <ScoreReviewDialog
        title="Review fix"
        summary="Change the time signature"
        change={{ current, proposed }}
        acceptDisabledReason={acceptDisabledReason}
        onAccept={vi.fn()}
        onReject={vi.fn()}
      />
    </TooltipPrimitives.Provider>,
  );
}

afterEach(cleanup);

describe("ScoreReviewDialog", () => {
  it("keeps every view control, including zoom, in one excerpt toolbar", () => {
    renderDialog();

    const toolbar = screen.getByRole("toolbar", { name: "Excerpt view" });
    expect(within(toolbar).getByRole("radiogroup", { name: "Comparison layout" })).toBeTruthy();
    expect(within(toolbar).getByRole("button", { name: "Zoom options" })).toBeTruthy();
    expect(within(toolbar).getByRole("slider", { name: "Zoom slider" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Accept" })).toHaveProperty("disabled", false);
  });

  it("disables Accept and shows the reason in the footer", () => {
    renderDialog("The score changed after this fix was proposed.");

    const accept = screen.getByRole("button", { name: "Accept" });
    expect(accept).toHaveProperty("disabled", true);
    expect(within(accept.parentElement!).getByRole("status").textContent).toBe(
      "The score changed after this fix was proposed.",
    );
  });
});
