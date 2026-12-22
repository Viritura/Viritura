import {
  isSwitchingPerformer,
  locateInstrumentChanges,
  resolvePartDisplayNames,
  type Part,
  type Performer,
  type Score,
} from "@viritura/core";
import { buildPerformerRoster, performerDisplayName, performerShortDisplayName } from "../../../score/performerRoster";
import { performersOnSharedStaves } from "../../../score/performerMutations";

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
  /** The name is just the instrument names, so the instruments line would repeat it. */
  namedAfterInstruments: boolean;
  /**
   * The player switches between its instruments rather than playing them
   * together: it has instrument changes, or its parts share a staff (a
   * doubling added before its first change). A performer whose parts keep
   * their own staves and has no changes plays them simultaneously.
   */
  switches: boolean;
}

/** Every player in score order, one row each, including single-instrument players. */
export function buildPerformerRows(score: Pick<Score, "parts" | "performers" | "layouts">): PerformerRow[] {
  const resolved = resolvePartDisplayNames(score.parts);
  const names = new Map(score.parts.map((part, index) => [part, resolved[index]!] as const));
  const doublers = new Set(performersOnSharedStaves(score));
  return buildPerformerRoster(score).map((entry) => {
    const parts = entry.kind === "performer" ? entry.parts : [entry.part];
    const partIds = parts.flatMap((part) => (part.id ? [part.id] : []));
    const instrumentNames = parts.map((part) => names.get(part)?.displayName ?? part.name);
    const instruments = instrumentNames.join(", ");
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
        namedAfterInstruments: true,
        switches: false,
      };
    }
    const name = performerDisplayName(entry.performer, score.parts);
    return {
      key,
      parts,
      partIds,
      performer: entry.performer,
      performerIndex: entry.performerIndex,
      name,
      shortName: performerShortDisplayName(entry.performer, score.parts),
      instruments,
      namedAfterInstruments: name === instrumentNames.join(" / "),
      switches: isSwitchingPerformer(entry.performer) || doublers.has(entry.performer),
    };
  });
}

/** The row of the player that holds `partId`. */
export function findPerformerRow(rows: readonly PerformerRow[], partId: string): PerformerRow | undefined {
  return rows.find((row) => row.partIds.includes(partId));
}

/** A rendered staff is safe to navigate from only if all its sources belong to one player. */
export function performerForStaff(rows: readonly PerformerRow[], partIds: readonly string[]): PerformerRow | undefined {
  const first = partIds[0];
  if (!first) return undefined;
  const row = findPerformerRow(rows, first);
  return row && partIds.every((id) => row.partIds.includes(id)) ? row : undefined;
}

/** One instrument change in a player's change list. */
export interface PerformerChangeEntry {
  measureIndex: number;
  /** The bar number shown in the score. */
  barNumber: number;
  /** The change falls partway through the bar rather than at its start. */
  midBar: boolean;
  part: Part;
}

/** A performer's instrument changes in musical order, with the instrument each switches to. */
export function performerChangeList(
  score: Pick<Score, "global" | "parts">,
  performer: Performer | undefined,
): PerformerChangeEntry[] {
  if (!performer) return [];
  return locateInstrumentChanges(score, performer).flatMap((change) => {
    const part = score.parts.find((candidate) => candidate.id === change.part);
    if (!part) return [];
    const measure = score.global.measures[change.measureIndex];
    return [
      {
        measureIndex: change.measureIndex,
        barNumber: measure?.number ?? change.measureIndex + 1,
        midBar: change.position[0] !== 0,
        part,
      },
    ];
  });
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
