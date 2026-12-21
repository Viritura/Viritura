import { isSwitchingPerformer, resolvePartDisplayNames, type Part, type Performer, type Score } from "@viritura/core";
import { buildPerformerRoster, performerDisplayName, performerShortDisplayName } from "../../../score/performerRoster";

/** One player in the Performers list: a native performer, or a part that no performer lists. */
export interface PerformerRow {
  /** Stable key: the player's first part id. */
  key: string;
  parts: Part[];
  partIds: string[];
  performer?: Performer;
  performerIndex?: number;
  name: string;
  shortName: string;
  /** The instruments the player holds, comma-separated. */
  instruments: string;
  /** The player switches between its instruments rather than playing them together. */
  switches: boolean;
}

/** Every player in score order, one row each, including single-instrument players. */
export function buildPerformerRows(score: Pick<Score, "parts" | "performers">): PerformerRow[] {
  const resolved = resolvePartDisplayNames(score.parts);
  const names = new Map(score.parts.map((part, index) => [part, resolved[index]!] as const));
  return buildPerformerRoster(score).map((entry) => {
    const parts = entry.kind === "performer" ? entry.parts : [entry.part];
    const partIds = parts.flatMap((part) => (part.id ? [part.id] : []));
    const instruments = parts.map((part) => names.get(part)?.displayName ?? part.name).join(", ");
    const key = partIds[0] ?? parts[0]?.name ?? "";
    if (entry.kind === "part") {
      const name = names.get(entry.part);
      return {
        key,
        parts,
        partIds,
        name: name?.displayName ?? entry.part.name,
        shortName: name?.displayShortName ?? entry.part.shortName ?? "",
        instruments,
        switches: false,
      };
    }
    return {
      key,
      parts,
      partIds,
      performer: entry.performer,
      performerIndex: entry.performerIndex,
      name: performerDisplayName(entry.performer, score.parts),
      shortName: performerShortDisplayName(entry.performer, score.parts),
      instruments,
      switches: isSwitchingPerformer(entry.performer),
    };
  });
}

/** The row of the player that holds `partId`. */
export function findPerformerRow(rows: readonly PerformerRow[], partId: string): PerformerRow | undefined {
  return rows.find((row) => row.partIds.includes(partId));
}

/** Which Performers page is open; at most one is visible at a time. */
export type PerformersPage =
  { kind: "list" } | { kind: "performer"; partId: string } | { kind: "instrument"; partId: string };

/** A resolved page with its player and instrument, falling back to the list when they no longer exist. */
export type ResolvedPerformersPage =
  { kind: "list" } | { kind: "performer"; row: PerformerRow } | { kind: "instrument"; row: PerformerRow; part: Part };

export function resolvePerformersPage(
  page: PerformersPage,
  rows: readonly PerformerRow[],
  parts: readonly Part[],
): ResolvedPerformersPage {
  if (page.kind === "list") return page;
  const row = findPerformerRow(rows, page.partId);
  if (!row) return { kind: "list" };
  if (page.kind === "performer") return { kind: "performer", row };
  const part = parts.find((candidate) => candidate.id === page.partId);
  return part ? { kind: "instrument", row, part } : { kind: "list" };
}
