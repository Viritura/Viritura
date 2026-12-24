import type { Score } from "@viritura/core";
import { extractMeasureIndex, extractPartIndex } from "../score/ElementPath";
import type { Selection } from "../store/selectionStore";
import { resolveSelectionScope } from "../store/selectionUtils";
import type { ScoreIssue } from "./anchors";
import type { FixProposal } from "./proposals";

/** Title of the review for fixing the findings inside the score selection. */
export function selectionFixTitle(count: number): string {
  return `Fix ${count} in selection`;
}

function selectedIds(selection: Selection): ReadonlySet<string> | undefined {
  switch (selection.kind) {
    case "single":
      return new Set([selection.elementId]);
    case "multi":
      return new Set(selection.elementIds);
    case "none":
    case "range":
    case "measure":
      return undefined;
  }
}

/**
 * The bars and parts a selection covers. A range whose ends are not events
 * (Select All starts on bar 1's full-measure rest, for example) still covers
 * the bars and parts named by its endpoint IDs.
 */
function selectionBars(selection: Selection, score: Score) {
  const scope = resolveSelectionScope(selection, score);
  if (scope || selection.kind !== "range") return scope;
  const parts = [selection.startElementId, selection.endElementId].map(extractPartIndex);
  const measures = [selection.startElementId, selection.endElementId].map(extractMeasureIndex);
  if (parts.includes(undefined) || measures.includes(undefined)) return null;
  const [startPart, endPart] = (parts as number[]).toSorted((a, b) => a - b);
  const [startMeasure, endMeasure] = (measures as number[]).toSorted((a, b) => a - b);
  return { startPart: startPart!, endPart: endPart!, startMeasure: startMeasure!, endMeasure: endMeasure! };
}

/**
 * Fix proposals for the findings inside the score selection. A finding is
 * inside when its anchor lies in the selection's bars and parts; when notes
 * or events are picked individually, a finding on a specific element also
 * needs that element to be one of them. A finding that spans every part
 * counts only when the selection covers every part too.
 */
export function selectionFixes(
  issues: readonly ScoreIssue[],
  selection: Selection,
  score: Score | null,
): readonly FixProposal[] {
  if (!score || selection.kind === "none") return [];
  const scope = selectionBars(selection, score);
  if (!scope) return [];
  const ids = selectedIds(selection);
  const allParts = scope.startPart <= 0 && scope.endPart >= score.parts.length - 1;
  const fixes = issues.flatMap(({ anchor, proposal }) => {
    if (!anchor || !proposal) return [];
    if (anchor.measureIndex < scope.startMeasure || anchor.measureIndex > scope.endMeasure) return [];
    if (anchor.partIndex === undefined) return allParts ? [proposal] : [];
    if (anchor.partIndex < scope.startPart || anchor.partIndex > scope.endPart) return [];
    if (ids && anchor.elementId !== undefined && !ids.has(anchor.elementId)) return [];
    return [proposal];
  });
  return [...new Set(fixes)];
}
