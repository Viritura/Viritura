import { expect, it } from "vitest";
import type { IssueMarker } from "../../../scorelint";
import type { MarkerPlacement } from "../scorelintMarkers";
import { markerSummary, overviewTicks } from "../scorelintOverview";

const marker = (severity: IssueMarker["severity"], message: string): IssueMarker => ({
  anchor: { measureIndex: 0 },
  severity,
  finding: { ruleId: "rule", severity, message, location: { selector: "/" } },
});

const placement = (y: number, ...markers: IssueMarker[]): MarkerPlacement => ({ key: String(y), x: 0, y, markers });

it("merges nearby findings into one overview tick led by the worst severity", () => {
  const info = marker("info", "Info");
  const error = marker("error", "Error");
  const ticks = overviewTicks(
    [placement(1000, info), placement(1001, error), placement(4000, marker("warning", "Late"))],
    "vertical",
    4000,
    400,
  );
  expect(ticks).toHaveLength(2);
  expect(ticks[0]).toMatchObject({ fraction: 0.25, marker: error, count: 2 });
  expect(ticks[1]?.fraction).toBe(1);
  expect(markerSummary(error, 2)).toBe("Error (+1 more)");
});
