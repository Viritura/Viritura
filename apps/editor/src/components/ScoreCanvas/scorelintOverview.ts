import type { WriteViewMode } from "@viritura/ui";
import type { IssueMarker } from "../../scorelint";
import { SEVERITY_RANK, type MarkerPlacement } from "./scorelintMarkers";

/** Direction the score scrolls in, and so the edge the overview rail runs along. */
export type OverviewAxis = "vertical" | "horizontal";

export function overviewAxis(viewMode: WriteViewMode): OverviewAxis {
  return viewMode === "horizon" || viewMode === "spread-h" ? "horizontal" : "vertical";
}

export interface OverviewTick {
  key: string;
  /** Position along the rail, 0 at the start of the score and 1 at its end. */
  fraction: number;
  /** Worst finding in the tick; the tick takes its colour and selects it. */
  marker: IssueMarker;
  count: number;
}

/** Rail pixels merged into one tick, so dense passages stay legible. */
const TICK_SPAN = 4;

/**
 * Overview ticks for findings along a rail `railLength` pixels long that
 * stands for `contentLength` score units. Findings within one tick span merge,
 * led by the worst severity, as in a code editor's overview ruler.
 */
export function overviewTicks(
  placements: readonly MarkerPlacement[],
  axis: OverviewAxis,
  contentLength: number,
  railLength: number,
): OverviewTick[] {
  if (contentLength <= 0 || railLength <= 0) return [];
  const ticks = new Map<number, OverviewTick>();
  for (const placement of placements) {
    const fraction = Math.min(1, Math.max(0, (axis === "vertical" ? placement.y : placement.x) / contentLength));
    const bucket = Math.round((fraction * railLength) / TICK_SPAN);
    const [worst] = placement.markers;
    if (!worst) continue;
    const tick = ticks.get(bucket);
    if (!tick) {
      ticks.set(bucket, { key: String(bucket), fraction, marker: worst, count: placement.markers.length });
      continue;
    }
    tick.count += placement.markers.length;
    if (SEVERITY_RANK[worst.severity] > SEVERITY_RANK[tick.marker.severity]) tick.marker = worst;
  }
  return [...ticks.values()].sort((left, right) => left.fraction - right.fraction);
}

/** Tooltip text for a group of findings: the lead message, and how many more share the spot. */
export function markerSummary(lead: IssueMarker, count: number): string {
  return count > 1 ? `${lead.finding.message} (+${count - 1} more)` : lead.finding.message;
}
