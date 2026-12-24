/**
 * Roster view of native MNX performers.
 *
 * The Performers tab lists players: a performer (one person playing two or
 * more parts) is one entry holding its parts, and a part that no performer
 * lists is a single-instrument entry. MNX requires a
 * performer to list at least two parts, so single-instrument players have no
 * performer object.
 */
import {
  type LayoutStaff,
  performersOfPart,
  resolvePartDisplayNames,
  type Part,
  type Performer,
  type Score,
} from "@viritura/core";

/** A roster entry for a performer and the parts it plays, in score order. */
interface PerformerRosterEntry {
  kind: "performer";
  performer: Performer;
  /** Index of the performer in `score.performers`. */
  performerIndex: number;
  parts: Part[];
}

/** A roster entry for a part that no performer lists. */
interface PartRosterEntry {
  kind: "part";
  part: Part;
}

export type RosterEntry = PerformerRosterEntry | PartRosterEntry;

/**
 * Group the score's parts into roster entries in score order. A part listed
 * by several performers joins the first one reached, preferring a switching
 * performer, so every part appears exactly once.
 */
export function buildPerformerRoster(score: Pick<Score, "parts" | "performers">): RosterEntry[] {
  const assigned = new Set<string>();
  const entries: RosterEntry[] = [];
  for (const part of score.parts) {
    if (part.id !== undefined && assigned.has(part.id)) continue;
    const performer = performersOfPart(score, part.id)[0];
    if (!performer) {
      entries.push({ kind: "part", part });
      if (part.id !== undefined) assigned.add(part.id);
      continue;
    }
    const members = score.parts.filter(
      (candidate) =>
        candidate.id !== undefined && performer.parts.includes(candidate.id) && !assigned.has(candidate.id),
    );
    for (const member of members) assigned.add(member.id!);
    entries.push({
      kind: "performer",
      performer,
      performerIndex: (score.performers ?? []).indexOf(performer),
      parts: members,
    });
  }
  return entries;
}

/** The display names of the performer's parts, in its authored order, joined with " / ". */
function joinedPartNames(
  performer: Performer,
  parts: readonly Part[],
  key: "displayName" | "displayShortName",
): string {
  const names = resolvePartDisplayNames(parts);
  return performer.parts
    .flatMap((id) => {
      const index = parts.findIndex((part) => part.id === id);
      return index >= 0 ? [names[index]![key]] : [];
    })
    .join(" / ");
}

/** The performer's name, or its parts' display names joined ("Flute 2 / Piccolo"). */
export function performerDisplayName(performer: Performer, parts: readonly Part[]): string {
  return performer.name?.trim() ? performer.name : joinedPartNames(performer, parts, "displayName");
}

/** The performer's short name, or its parts' short names joined. */
export function performerShortDisplayName(performer: Performer, parts: readonly Part[]): string {
  return performer.shortName?.trim() ? performer.shortName : joinedPartNames(performer, parts, "displayShortName");
}

/**
 * The ids of every part that moves with `partId` in the roster: the parts of
 * its performers, in score order, or just `partId` for a single-instrument
 * player.
 */
export function performerBlockPartIds(score: Pick<Score, "parts" | "performers">, partId: string): string[] {
  const block = new Set([partId]);
  for (const performer of performersOfPart(score, partId)) for (const id of performer.parts) block.add(id);
  return score.parts.flatMap((part) => (part.id !== undefined && block.has(part.id) ? [part.id] : []));
}

/** Assign the performer an id unique among the score's ids, returning the updated score and the id. */
export function ensurePerformerId(score: Score, performer: Performer): { score: Score; id: string } {
  if (performer.id) return { score, id: performer.id };
  const used = new Set([
    ...score.parts.flatMap((part) => (part.id ? [part.id] : [])),
    ...(score.performers ?? []).flatMap((candidate) => (candidate.id ? [candidate.id] : [])),
  ]);
  let next = 1;
  while (used.has(`performer-${next}`)) next++;
  const id = `performer-${next}`;
  return {
    score: {
      ...score,
      performers: (score.performers ?? []).map((candidate) =>
        candidate === performer ? { ...performer, id } : candidate,
      ),
    },
    id,
  };
}

/** Rename a performer; blank names are removed so the joined default shows. */
export function renamePerformer(
  score: Score,
  performerIndex: number,
  updates: Partial<Pick<Performer, "name" | "shortName">>,
): Score {
  const performer = score.performers?.[performerIndex];
  if (!performer) return score;
  const next: Performer = { ...performer };
  for (const key of ["name", "shortName"] as const) {
    if (!(key in updates)) continue;
    const value = updates[key]?.trim();
    if (value) next[key] = value;
    else delete next[key];
  }
  const performers = [...score.performers!];
  performers[performerIndex] = next;
  return { ...score, performers };
}

export type PerformerChangeLabels = Pick<
  Performer,
  "showChangeLabel" | "showAdvanceReminder" | "changeLabelName" | "changeReminderTemplate"
>;

/** Update change-label settings; an `undefined` value removes the setting. */
export function setPerformerChangeLabels(
  score: Score,
  performerIndex: number,
  updates: Partial<PerformerChangeLabels>,
): Score {
  const performer = score.performers?.[performerIndex];
  if (!performer) return score;
  const next: Performer = { ...performer };
  for (const key of ["showChangeLabel", "showAdvanceReminder"] as const) {
    if (!(key in updates)) continue;
    const value = updates[key];
    if (value === undefined) delete next[key];
    else next[key] = value;
  }
  if ("changeLabelName" in updates) {
    if (updates.changeLabelName === undefined) delete next.changeLabelName;
    else next.changeLabelName = updates.changeLabelName;
  }
  if ("changeReminderTemplate" in updates) {
    const text = updates.changeReminderTemplate?.trim();
    if (text) next.changeReminderTemplate = text;
    else delete next.changeReminderTemplate;
  }
  const performers = [...score.performers!];
  performers[performerIndex] = next;
  return { ...score, performers };
}

/**
 * The part a "Remove doubling" command on `staff` may delete: a source that
 * shares a performer with another source on the staff. Condensed staves pair
 * independent players, so their sources are never doublings.
 */
export function doublingPartOnStaff(
  score: Pick<Score, "performers">,
  staff: LayoutStaff | undefined,
  sourceIndex: number,
): string | undefined {
  const partId = staff?.sources[sourceIndex]?.part;
  if (!staff || !partId) return undefined;
  const sharesPerformer = performersOfPart(score, partId).some((performer) =>
    staff.sources.some((source, index) => index !== sourceIndex && performer.parts.includes(source.part)),
  );
  return sharesPerformer ? partId : undefined;
}

/** Whether a layout shows one player: a single part, or parts all played by one performer. */
export function isSinglePlayerLayout(score: Pick<Score, "performers">, partIds: ReadonlySet<string>): boolean {
  if (partIds.size <= 1) return true;
  const ids = [...partIds];
  return (score.performers ?? []).some((performer) => ids.every((id) => performer.parts.includes(id)));
}

/** Sources of one layout staff that one player plays: a performer's parts, or an unrelated single source. */
export interface StaffPlayerSources<Source extends { part: string }> {
  performer?: Performer;
  sources: { source: Source; index: number }[];
}

/**
 * Group a staff's sources by the performer that plays them, in source order.
 * A staff whose sources form one group is a doubling; several groups are
 * independent players condensed onto one staff.
 */
export function groupStaffSourcesByPerformer<Source extends { part: string }>(
  score: Pick<Score, "performers">,
  sources: readonly Source[],
): StaffPlayerSources<Source>[] {
  const groups: StaffPlayerSources<Source>[] = [];
  sources.forEach((source, index) => {
    const performer = performersOfPart(score, source.part).find((candidate) =>
      sources.some((other, otherIndex) => otherIndex !== index && candidate.parts.includes(other.part)),
    );
    const group = performer ? groups.find((candidate) => candidate.performer === performer) : undefined;
    if (group) group.sources.push({ source, index });
    else groups.push({ ...(performer ? { performer } : {}), sources: [{ source, index }] });
  });
  return groups;
}
