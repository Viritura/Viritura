import type { NoteEvent, Score } from "@viritura/core";
import { resolveTargetEvent, type ContentTarget } from "./contentTarget";
import { produce } from "./scoreClone";

export type RestPositionTarget = ContentTarget;

const REST_POSITION_SCOPE = { tremolo: true, grace: true } as const;

function selectedEvent(score: Score, target: RestPositionTarget): NoteEvent | null {
  return resolveTargetEvent(score, target, REST_POSITION_SCOPE);
}

export function setRestStaffPositionInScore(
  score: Score,
  target: RestPositionTarget,
  staffPosition: number | null,
): Score {
  const event = selectedEvent(score, target);
  if (!event?.rest || (staffPosition !== null && !Number.isInteger(staffPosition))) return score;
  if (
    event.rest.staffPosition === staffPosition ||
    (staffPosition === null && event.rest.staffPosition === undefined)
  ) {
    return score;
  }

  return produce(score, (draft) => {
    const rest = selectedEvent(draft, target)!.rest!;
    if (staffPosition === null) delete rest.staffPosition;
    else rest.staffPosition = staffPosition;
  });
}
