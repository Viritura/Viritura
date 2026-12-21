/**
 * The instrument-change submenu's content and commands: which instruments the
 * selected player can switch to at the selected bar, and the switches
 * themselves, applied with no dialog.
 */
import type { Score } from "@viritura/core";
import type { InstrumentChangeMenuState } from "../components/menuBarItems";
import type { SelectionState } from "../store/selectionStore";
import {
  activeBarPartIndex,
  hasBarChange,
  performerChoices,
  removeBarInstrumentChange,
  resolveBarInstrumentTarget,
  switchToPart,
  type BarChangeResult,
  type BarInstrumentTarget,
} from "./barChanges";

/** Submenu content for the selection, or undefined when it is not one bar of one part. */
export function instrumentChangeMenuState(
  score: Score | null,
  selection: SelectionState,
): InstrumentChangeMenuState | undefined {
  const target = resolveBarInstrumentTarget(score, selection);
  if (!score || !target) return undefined;
  return {
    choices: performerChoices(score, target).map((choice) => ({
      partIndex: choice.partIndex,
      label: choice.displayName,
      active: choice.active,
      ...(choice.blocked ? { blocked: choice.blocked } : {}),
    })),
    canAddTuning: !score.parts[activeBarPartIndex(score, target)]?.kit,
    canRemoveChange: hasBarChange(score, target),
  };
}

/** Apply a change to the selected bar, or report why it cannot be made. */
function applyBarInstrumentChange(
  score: Score | null,
  selection: SelectionState,
  change: (score: Score, target: BarInstrumentTarget) => BarChangeResult,
): BarChangeResult | null {
  const target = resolveBarInstrumentTarget(score, selection);
  if (!score || !target) return null;
  return change(score, target);
}

export function switchSelectedBarInstrument(
  score: Score | null,
  selection: SelectionState,
  partIndex: number,
): BarChangeResult | null {
  return applyBarInstrumentChange(score, selection, (latest, target) => switchToPart(latest, target, partIndex));
}

export function removeSelectedBarInstrumentChange(
  score: Score | null,
  selection: SelectionState,
): BarChangeResult | null {
  return applyBarInstrumentChange(score, selection, removeBarInstrumentChange);
}
