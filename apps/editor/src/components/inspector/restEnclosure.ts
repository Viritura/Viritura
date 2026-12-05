import { isRest, type BracketEnclosureSymbol, type Score, type Sequence } from "@viritura/core";
import type { NotationSelectionTarget } from "../../commands/notationInspectorCommands";
import { produce } from "../../score/scoreClone";
import { resolveTargetContent } from "../../score/contentTarget";

interface EnclosureHolder {
  markings?: { enclosure?: { symbol: BracketEnclosureSymbol } };
}

/** An empty full-measure sequence stores its rest markings on `fullMeasure`, not on an event. */
function emptyFullMeasure(sequence: Sequence | undefined) {
  return sequence?.fullMeasure && sequence.content.length === 0 ? sequence.fullMeasure : undefined;
}

function applyEnclosure(holder: EnclosureHolder, symbol: BracketEnclosureSymbol | undefined): void {
  if (symbol) {
    holder.markings = { ...holder.markings, enclosure: { symbol } };
    return;
  }
  if (!holder.markings?.enclosure) return;
  delete holder.markings.enclosure;
  if (Object.keys(holder.markings).length === 0) delete holder.markings;
}

export function selectedFullMeasureRest(score: Score | null, target: NotationSelectionTarget | null) {
  if (!score || target?.sequenceIndex === undefined) return undefined;
  return emptyFullMeasure(
    score.parts[target.partIndex]?.measures[target.measureIndex]?.sequences[target.sequenceIndex],
  );
}

/** Set or clear the enclosure on the selected ordinary or full-measure rest. */
export function setRestEnclosureInScore(
  score: Score,
  target: NotationSelectionTarget,
  symbol: BracketEnclosureSymbol | undefined,
): Score {
  const { sequenceIndex, eventIndex } = target;
  if (sequenceIndex === undefined) return score;
  return produce(score, (draft) => {
    const sequence = draft.parts[target.partIndex]?.measures[target.measureIndex]?.sequences[sequenceIndex];
    const fullMeasure = emptyFullMeasure(sequence);
    if (fullMeasure) {
      applyEnclosure(fullMeasure, symbol);
      return;
    }
    if (eventIndex === undefined) return;
    const selected = resolveTargetContent(
      draft,
      { ...target, sequenceIndex, eventIndex },
      { tremolo: true, grace: true, nested: true },
    );
    if (selected?.type !== "event" || !isRest(selected)) return;
    if (symbol) applyEnclosure((selected.rest ??= {}), symbol);
    else if (selected.rest) applyEnclosure(selected.rest, undefined);
  });
}
