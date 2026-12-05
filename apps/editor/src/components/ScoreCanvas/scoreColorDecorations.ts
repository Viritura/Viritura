import type { Score } from "@viritura/core";
import type { DisplayList, RenderCommand } from "@viritura/renderer";
import { colorDisplayListElements, hiddenItemColorForScore } from "../../score/hiddenItems";
import { noteRangeElementColor } from "./instrumentNoteRangeHighlights";

type ElementColor = (command: RenderCommand, id: string) => string | undefined;

// Keyed by both stable callbacks so the combined callback, and the recolored
// layers cached under it, survive while neither input changes.
const combinedColors = new WeakMap<ElementColor, WeakMap<ElementColor, ElementColor>>();

function combinedColor(range: ElementColor, hidden: ElementColor, create: boolean): ElementColor | undefined {
  let byHidden = combinedColors.get(range);
  let color = byHidden?.get(hidden);
  if (color || !create) return color;
  // Range warnings take precedence over the hidden tint on the same element.
  color = (command, id) => range(command, id) ?? hidden(command, id);
  if (!byHidden) {
    byHidden = new WeakMap();
    combinedColors.set(range, byHidden);
  }
  byHidden.set(hidden, color);
  return color;
}

/**
 * Apply note-range warnings and, when shown, the hidden-item tint in a single
 * recolor pass so each frame copies its flattened commands at most once.
 */
export function decorateScoreColors(displayList: DisplayList, score: Score | null, showHiddenItems: boolean) {
  const hidden = showHiddenItems ? hiddenItemColorForScore(score) : undefined;
  const range = noteRangeElementColor(score);
  if (!range) return hidden ? colorDisplayListElements(displayList, hidden) : displayList;
  if (!hidden) return colorDisplayListElements(displayList, range.color, range.transition);
  const previous = range.transition && combinedColor(range.transition.from, hidden, false);
  return colorDisplayListElements(
    displayList,
    combinedColor(range.color, hidden, true)!,
    previous ? { from: previous, changedIds: range.transition!.changedIds } : undefined,
  );
}
