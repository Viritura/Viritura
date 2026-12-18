import type { CondensingLabelSlot, PartMeasure, Score } from "@viritura/core";
import { barStartChange } from "../instrumentChanges";

/** A generated label the engraver draws without a stored text item of its own. */
export type GeneratedLabelTarget =
  | { kind: "condensing"; partIndex: number; measureIndex: number; slot: CondensingLabelSlot }
  | { kind: "instrument-change" | "instrument-reminder"; partIndex: number; measureIndex: number };

/** Stored display override; absent fields keep the generated text and default visibility. */
export interface GeneratedLabelOverride {
  text?: string;
  hidden?: boolean;
}

const GENERATED_LABEL_ID = /^p(\d+)\/m(\d+)\/expr-(?:condlabel-(entry|unison)|inst(change|reminder)\d+)$/;

export function parseGeneratedLabelId(elementId: string): GeneratedLabelTarget | null {
  const match = GENERATED_LABEL_ID.exec(elementId);
  if (!match) return null;
  const partIndex = Number(match[1]);
  const measureIndex = Number(match[2]);
  if (match[3]) return { kind: "condensing", partIndex, measureIndex, slot: match[3] as CondensingLabelSlot };
  return { kind: match[4] === "change" ? "instrument-change" : "instrument-reminder", partIndex, measureIndex };
}

/** The stored override, or null when the label's owner no longer exists. */
export function readGeneratedLabelOverride(score: Score, target: GeneratedLabelTarget): GeneratedLabelOverride | null {
  const part = score.parts[target.partIndex];
  const measure = part?.measures[target.measureIndex];
  if (!part || !measure) return null;
  if (target.kind === "condensing") {
    const stored = measure.condensingLabels?.find((label) => label.slot === target.slot);
    return {
      ...(stored?.text !== undefined ? { text: stored.text } : {}),
      ...(stored?.hidden ? { hidden: true } : {}),
    };
  }
  const change = barStartChange(part, target.measureIndex);
  if (!change) return null;
  return { ...(target.kind === "instrument-change" ? change.instruction : change.reminder) };
}

function normalized(override: GeneratedLabelOverride): GeneratedLabelOverride {
  const text = override.text?.trim() ? override.text : undefined;
  return {
    ...(text !== undefined ? { text } : {}),
    ...(override.hidden !== undefined ? { hidden: override.hidden } : {}),
  };
}

function withMeasure(score: Score, target: GeneratedLabelTarget, edit: (measure: PartMeasure) => PartMeasure): Score {
  const parts = score.parts.slice();
  const part = parts[target.partIndex]!;
  const measures = part.measures.slice();
  measures[target.measureIndex] = edit(measures[target.measureIndex]!);
  parts[target.partIndex] = { ...part, measures };
  return { ...score, parts };
}

/**
 * Replaces the label's stored override. Blank text restores the generated
 * text; for condensing labels only `hidden: true` is stored, because shown is
 * their default.
 */
export function setGeneratedLabelOverride(
  score: Score,
  target: GeneratedLabelTarget,
  override: GeneratedLabelOverride,
): Score | null {
  if (!readGeneratedLabelOverride(score, target)) return null;
  const next = normalized(override);
  if (target.kind === "condensing") {
    const stored = {
      slot: target.slot,
      ...(next.text !== undefined ? { text: next.text } : {}),
      ...(next.hidden ? { hidden: true } : {}),
    };
    return withMeasure(score, target, (measure) => {
      const { condensingLabels: _previous, ...rest } = measure;
      const labels = [
        ...(measure.condensingLabels ?? []).filter((label) => label.slot !== target.slot),
        ...(Object.keys(stored).length > 1 ? [stored] : []),
      ];
      return labels.length > 0 ? { ...rest, condensingLabels: labels } : rest;
    });
  }
  const field = target.kind === "instrument-change" ? "instruction" : "reminder";
  return withMeasure(score, target, (measure) => ({
    ...measure,
    instrumentChanges: measure.instrumentChanges?.map((change) => {
      if ((change.position?.fraction[0] ?? 0) !== 0) return change;
      const { [field]: _previous, ...rest } = change;
      return Object.keys(next).length > 0 ? { ...rest, [field]: next } : rest;
    }),
  }));
}

/** Deleting a generated condensing label hides it; the condensing decision is unchanged. */
export function hideCondensingLabelByElementId(score: Score, elementId: string): Score | null {
  const target = parseGeneratedLabelId(elementId);
  if (target?.kind !== "condensing") return null;
  const current = readGeneratedLabelOverride(score, target);
  if (!current || current.hidden) return null;
  return setGeneratedLabelOverride(score, target, { ...current, hidden: true });
}
