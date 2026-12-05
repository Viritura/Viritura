import { reduceFraction, type Score } from "@viritura/core";
import { sequenceContentBeats } from "../commands/noteCommands";
import { resolveEventLocation } from "../score/ElementPath";
import type { SelectionState } from "../store/selectionStore";

export function clefSelectionPosition(
  score: Score,
  selection: SelectionState,
): { position?: { fraction: [number, number] }; staff?: number } {
  if (selection.kind !== "single") return {};
  const location = resolveEventLocation(selection.elementId, score);
  if (!location) return {};
  const sequence = score.parts[location.partIndex]?.measures[location.measureIndex]?.sequences[location.sequenceIndex];
  if (!sequence) return {};
  const beatOffset = sequence.content
    .slice(0, location.eventIndex)
    .reduce((sum, content) => sum + sequenceContentBeats(content), 0);
  return {
    ...(beatOffset > 0 && { position: { fraction: reduceFraction(Math.round(beatOffset * 1024), 4096) } }),
    staff: sequence.staff,
  };
}
