import type { Part, Pitch, PositionedStringConfig, Score } from "@viritura/core";
import { produce } from "../scoreClone";
import { isPercussionPart } from "../kitInput";
import { assignTablatureStrings } from "./stringAssignment";
import { hasDefaultStringTuning } from "./stringTuningPresets";

export interface StringTuningEdit {
  /** Open strings, string 1 (highest) first. Null removes every tuning from the part. */
  strings: readonly Pitch[] | null;
  /** Give notes without tablature a string under the new tuning. */
  assignStrings: boolean;
}

function isBarStart(config: PositionedStringConfig): boolean {
  return !config.position || (config.position.fraction[0] === 0 && config.position.graceIndex === undefined);
}

/** The part's opening tuning: its first string configuration in score order. */
export function partStringTuning(part: Part | undefined): Pitch[] | null {
  for (const measure of part?.measures ?? []) {
    const configs = measure.stringConfigs;
    if (!configs?.length) continue;
    const opening = configs.find(isBarStart) ?? configs[0]!;
    return opening.config.strings.map((s) => ({ ...s.pitch }) as Pitch);
  }
  return null;
}

/** Whether a part already carries native string tunings. */
export function partHasStringTuning(part: Part | undefined): boolean {
  return !!part?.measures.some((m) => !!m.stringConfigs?.length);
}

/** Offer string tuning for tuned parts and for catalog instruments that are usually tuned. */
export function canEditStringTuning(part: Part | undefined): boolean {
  if (!part || isPercussionPart(part)) return false;
  return partHasStringTuning(part) || hasDefaultStringTuning(part._x?.viritura?.instrumentId);
}

/**
 * Write the part's opening tuning as a bar-start `stringConfigs` entry on its
 * first measure. Later tuning changes are left untouched.
 */
export function applyStringTuning(score: Score, partIndex: number, edit: StringTuningEdit): Score {
  return produce(score, (draft) => {
    const part = draft.parts[partIndex];
    const first = part?.measures[0];
    if (!part || !first) return;
    if (!edit.strings) {
      for (const measure of part.measures) delete measure.stringConfigs;
      return;
    }
    const config: PositionedStringConfig = {
      config: { strings: edit.strings.map((pitch) => ({ pitch: { ...pitch } })) },
    };
    const rest = (first.stringConfigs ?? []).filter((c) => !isBarStart(c));
    first.stringConfigs = [config, ...rest];
    if (edit.assignStrings) assignTablatureStrings(part);
  });
}
