import type { Score } from "@viritura/core";
import { readGeneratedLabelOverride, setGeneratedLabelOverride } from "../generatedLabels";
import { activeBarPartIndex, type BarInstrumentTarget } from "./barChanges";

/** Per-change label overrides; `hidden` undefined inherits the house style. */
export interface ChangeLabelState {
  text: string;
  hidden: boolean | undefined;
  reminderText: string;
  reminderHidden: boolean | undefined;
}

export const INHERITED_LABELS: ChangeLabelState = {
  text: "",
  hidden: undefined,
  reminderText: "",
  reminderHidden: undefined,
};

/** The label overrides stored on the part the player switches to at the target bar. */
export function readChangeLabels(score: Score, target: BarInstrumentTarget): ChangeLabelState {
  const partIndex = activeBarPartIndex(score, target);
  const label = readGeneratedLabelOverride(score, { partIndex, measureIndex: target.measureIndex, slot: "entry" });
  const reminder = readGeneratedLabelOverride(score, {
    partIndex,
    measureIndex: target.measureIndex,
    slot: "reminder",
  });
  return {
    text: label?.text ?? "",
    hidden: label?.hidden,
    reminderText: reminder?.text ?? "",
    reminderHidden: reminder?.hidden,
  };
}

/** Store the change label and advance reminder overrides on the incoming part at the target bar. */
export function applyChangeLabels(score: Score, target: BarInstrumentTarget, labels: ChangeLabelState): Score {
  const partIndex = activeBarPartIndex(score, target);
  const at = { partIndex, measureIndex: target.measureIndex };
  const labelled =
    setGeneratedLabelOverride(score, { ...at, slot: "entry" }, { text: labels.text, hidden: labels.hidden }) ?? score;
  return (
    setGeneratedLabelOverride(
      labelled,
      { ...at, slot: "reminder" },
      { text: labels.reminderText, hidden: labels.reminderHidden },
    ) ?? labelled
  );
}
