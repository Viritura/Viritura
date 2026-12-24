/**
 * Part scores and doubling staves for native MNX performers.
 *
 * A part score shows one player. When the part belongs to a performer, the
 * player is the performer: every part it plays shares the part score's
 * staves, the score takes the performer's name, and each staff's label
 * targets the performer so other MNX software names the player too.
 */
import type { LayoutContent, LayoutStaff, Score } from "@viritura/core";
import { performersOfPart, resolvePartDisplayName } from "@viritura/core";
import { ensurePerformerId, performerDisplayName } from "../score/performerRoster";

export interface PartScoreEntry {
  /** The score with any performer id the new labels reference. */
  score: Score;
  layout: { id: string; content: LayoutContent[] };
  scoreDef: { name: string; layout: string };
}

function partScoreContent(partIds: readonly string[], staffCount: number, labelTarget?: string): LayoutContent[] {
  const staves: LayoutStaff[] = [];
  for (let staff = 1; staff <= staffCount; staff++) {
    staves.push({
      type: "staff",
      sources: partIds.map((part) => (staffCount > 1 ? { part, staff } : { part })),
      ...(labelTarget ? { labelRef: { target: labelTarget, ref: "auto" as const } } : {}),
    });
  }
  return staffCount > 1 ? [{ type: "group", symbol: "brace", content: staves }] : staves;
}

/** Build the layout and score definition for the part score of `partId`'s player. */
export function buildPartScoreEntry(score: Score, partId: string): PartScoreEntry | null {
  const part = score.parts.find((candidate) => candidate.id === partId);
  if (!part) return null;
  const id = `layout-part-${partId}-${Date.now()}`;
  const performer = performersOfPart(score, partId)[0];
  if (!performer) {
    const displayInfo = resolvePartDisplayName(partId, score.parts);
    return {
      score,
      layout: { id, content: partScoreContent([partId], part.staves ?? 1) },
      scoreDef: { name: displayInfo?.displayName ?? part.name ?? partId, layout: id },
    };
  }
  const members = score.parts.filter(
    (candidate) => candidate.id !== undefined && performer.parts.includes(candidate.id),
  );
  const staffCount = Math.max(...members.map((member) => member.staves ?? 1));
  const named = ensurePerformerId(score, performer);
  return {
    score: named.score,
    layout: {
      id,
      content: partScoreContent(
        members.map((member) => member.id!),
        staffCount,
        named.id,
      ),
    },
    scoreDef: { name: performerDisplayName(performer, score.parts), layout: id },
  };
}
