import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import type { Score } from "@viritura/core";
import type { DisplayList } from "@viritura/renderer";
import { TooltipPrimitives } from "@viritura/ui";
import type { IssueMarker } from "../../../scorelint";
import type { Finding } from "../../../scorelint/report";
import { ScorelintMarkerLayer } from "../ScorelintMarkerLayer";
import type { MarkerPlacement } from "../scorelintMarkers";

const placements = vi.hoisted(() => ({ current: [] as MarkerPlacement[] }));
vi.mock("../scorelintMarkers", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../scorelintMarkers")>()),
  scorelintPlacements: () => placements.current,
}));

afterEach(cleanup);

function marker(message: string, fixable: boolean): IssueMarker {
  return {
    anchor: { measureIndex: 0, partIndex: 0, elementId: "e1" },
    severity: "warning",
    finding: { ruleId: "rhythm/beam-boundary", severity: "warning", message } as Finding,
    fixable,
  };
}

function renderLayer(lead: IssueMarker) {
  placements.current = [{ key: "e1", x: 50, y: 100, area: { x: 40, y: 100, width: 20, height: 20 }, markers: [lead] }];
  const onSelect = vi.fn();
  const onFix = vi.fn();
  const { container } = render(
    <TooltipPrimitives.Provider delayDuration={0}>
      <ScorelintMarkerLayer
        displayList={{} as DisplayList}
        displayListVersion={0}
        score={{} as Score}
        selectedScoreIndex={0}
        markers={[lead]}
        viewMode="page"
        viewport={{ zoom: 1, scrollX: 0, scrollY: 0 }}
        onSelect={onSelect}
        onFix={onFix}
      />
    </TooltipPrimitives.Provider>,
  );
  // The layer tracks hover on its host, which is the render container here.
  act(() => {
    container.dispatchEvent(new MouseEvent("pointermove", { clientX: 50, clientY: 110, bubbles: true }));
  });
  return { onSelect, onFix };
}

it("offers a hovered finding's fix beside its badge and opens the fix review", () => {
  const lead = marker("Beam across the half bar", true);
  const { onSelect, onFix } = renderLayer(lead);
  fireEvent.click(screen.getByRole("button", { name: "Fix: Beam across the half bar" }));
  expect(onFix).toHaveBeenCalledWith(lead);
  fireEvent.click(screen.getByRole("button", { name: "Beam across the half bar. Show in Issues" }));
  expect(onSelect).toHaveBeenCalledWith(lead, { scroll: false });
});

it("shows only the badge when the finding has no proposed fix", () => {
  renderLayer(marker("Rest hides the beat", false));
  expect(screen.getByRole("button", { name: "Rest hides the beat. Show in Issues" })).toBeTruthy();
  expect(screen.queryByRole("button", { name: /^Fix:/ })).toBeNull();
});
