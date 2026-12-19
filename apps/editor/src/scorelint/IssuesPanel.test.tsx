import { fireEvent, render, screen, within } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { IssuesPanel } from "./IssuesPanel";
import type { ScoreIssue } from "./anchors";

it("shows unplaced findings and their evidence without hiding coverage limitations", () => {
  const issue: ScoreIssue = {
    anchor: null,
    finding: {
      ruleId: "rhythm/strong-boundary",
      severity: "warning",
      location: { selector: "/part", partId: "Flute", measure: "12" },
      message: "The rest obscures a beat.",
      assumptions: ["The meter is grouped in two."],
      evidence: ["The rest spans the midpoint."],
    },
  };
  const onReveal = vi.fn(() => "This finding has no reliable position in the score.");
  render(
    <IssuesPanel
      score={null}
      scope={null}
      issues={[issue]}
      onReveal={onReveal}
      state={{
        kind: "report",
        revision: 1,
        wire: {},
        report: {
          schemaVersion: 1,
          sourceFormat: "mnx",
          findings: [issue.finding],
          coverage: [{ ruleId: "example/external", status: "notChecked", reasons: ["Native plug-in unavailable"] }],
          limitations: [],
        },
      }}
    />,
  );
  fireEvent.click(screen.getByText(/Check coverage:/));
  expect(screen.getByText(/Native plug-in unavailable/)).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: /rest obscures a beat/ }));
  const details = within(screen.getByRole("region", { name: "Finding details" }));
  expect(details.getByText("The rest spans the midpoint.")).toBeTruthy();
  expect(details.getByText("The meter is grouped in two.")).toBeTruthy();
  expect(details.getByText(/no reliable position/)).toBeTruthy();
  expect(onReveal).toHaveBeenCalledWith(issue);
  fireEvent.change(screen.getByLabelText("Measure"), { target: { value: "13" } });
  expect(screen.getByText("No findings match these filters.")).toBeTruthy();
});
