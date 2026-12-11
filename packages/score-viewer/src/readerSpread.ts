import type { SystemGeometry } from "@viritura/score-engine";
import type { ScoreCoverPagePolicy } from "./types";

export function readerCoverPageOffset(
  policy: ScoreCoverPagePolicy | undefined,
  systems: readonly SystemGeometry[],
): boolean {
  if (policy === "on") return true;
  if (policy === "off") return false;
  return systems.some((system) => system.page > 0) && !systems.some((system) => system.page === 0);
}
