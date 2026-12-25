import { layoutStaves } from "./systemLayouts";

type Json = Record<string, unknown>;

function isRecord(value: unknown): value is Json {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function records(value: unknown): Json[] {
  return Array.isArray(value) ? value.filter(isRecord) : [];
}

/** The player shown by each part: one ID stands for all parts of a player who doubles. */
export interface StaffPlayers {
  playerOf(partId: string): string;
  /** The parts `player` plays, in performer order. */
  partsOf(player: string): readonly string[];
}

/**
 * Group the parts that share a staff of the full layout because one MNX
 * performer plays them. Denigma lists every such part on the full layout's
 * staff but only the instrument in effect on a system's staff, so comparing
 * the two by part would mistake the other instruments for hidden staves. A
 * performer whose parts keep separate staves is not grouped: each of its
 * staves can be hidden alone.
 */
export function findStaffPlayers(performers: unknown, fullLayout: unknown[]): StaffPlayers {
  const players = new Map<string, string>();
  const members = new Map<string, string[]>();
  const staffParts = layoutStaves(fullLayout).map(
    (staff) => new Set(records(staff["sources"]).map((source) => String(source["part"]))),
  );
  for (const performer of records(performers)) {
    const parts = Array.isArray(performer["parts"]) ? performer["parts"].map(String) : [];
    const shared = parts.filter((part) =>
      staffParts.some((staff) => staff.has(part) && parts.some((other) => other !== part && staff.has(other))),
    );
    const [player] = shared;
    if (player === undefined || shared.some((part) => players.has(part))) continue;
    for (const part of shared) players.set(part, player);
    members.set(player, shared);
  }
  return {
    playerOf: (partId) => players.get(partId) ?? partId,
    partsOf: (player) => members.get(player) ?? [player],
  };
}
