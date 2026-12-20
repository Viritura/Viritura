import {
  isSwitchingPerformer,
  locateInstrumentChanges,
  type CondensingLabelSlot,
  type PartMeasure,
  type Score,
} from "@viritura/core";

/** A generated label the engraver draws without a stored text item of its own. */
export interface GeneratedLabelTarget {
  partIndex: number;
  measureIndex: number;
  slot: CondensingLabelSlot;
}

/** Stored display override; absent fields keep the generated text and default visibility. */
export interface GeneratedLabelOverride {
  text?: string;
  hidden?: boolean;
}

const GENERATED_LABEL_ID = /^p(\d+)\/m(\d+)\/expr-condlabel-(entry|unison|reminder)$/;

export function parseGeneratedLabelId(elementId: string): GeneratedLabelTarget | null {
  const match = GENERATED_LABEL_ID.exec(elementId);
  if (!match) return null;
  return { partIndex: Number(match[1]), measureIndex: Number(match[2]), slot: match[3] as CondensingLabelSlot };
}

/** Whether the part enters at a performer instrument change starting this (non-first) bar. */
export function isPerformerChangeEntry(score: Score, partIndex: number, measureIndex: number): boolean {
  const partId = score.parts[partIndex]?.id;
  if (partId === undefined || measureIndex === 0) return false;
  return (score.performers ?? []).some(
    (performer) =>
      isSwitchingPerformer(performer) &&
      locateInstrumentChanges(score, performer).some(
        (change, order) =>
          order > 0 && change.part === partId && change.measureIndex === measureIndex && change.position[0] === 0,
      ),
  );
}

/** Performer change labels and reminders inherit house-style visibility when no override is stored. */
export function inheritsHouseStyle(score: Score, target: GeneratedLabelTarget): boolean {
  return (
    target.slot === "reminder" ||
    (target.slot === "entry" && isPerformerChangeEntry(score, target.partIndex, target.measureIndex))
  );
}

/** The stored override, or null when the label's owner no longer exists. */
export function readGeneratedLabelOverride(score: Score, target: GeneratedLabelTarget): GeneratedLabelOverride | null {
  const measure = score.parts[target.partIndex]?.measures[target.measureIndex];
  if (!measure) return null;
  const stored = measure.condensingLabels?.find((label) => label.slot === target.slot);
  const keepsShown = inheritsHouseStyle(score, target);
  return {
    ...(stored?.text !== undefined ? { text: stored.text } : {}),
    ...(stored?.hidden || (keepsShown && stored?.hidden === false) ? { hidden: stored.hidden } : {}),
  };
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
 * text. Plain condensing labels store only `hidden: true`, because shown is
 * their default; performer change labels also store an explicit `hidden: false`
 * that overrides a house style hiding them.
 */
export function setGeneratedLabelOverride(
  score: Score,
  target: GeneratedLabelTarget,
  override: GeneratedLabelOverride,
): Score | null {
  if (!readGeneratedLabelOverride(score, target)) return null;
  const next = normalized(override);
  const storeHidden = next.hidden === true || (next.hidden === false && inheritsHouseStyle(score, target));
  const stored = {
    slot: target.slot,
    ...(next.text !== undefined ? { text: next.text } : {}),
    ...(storeHidden ? { hidden: next.hidden } : {}),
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

/** Deleting a generated label hides it; the condensing or instrument change is unchanged. */
export function hideCondensingLabelByElementId(score: Score, elementId: string): Score | null {
  const target = parseGeneratedLabelId(elementId);
  if (!target) return null;
  const current = readGeneratedLabelOverride(score, target);
  if (!current || current.hidden) return null;
  return setGeneratedLabelOverride(score, target, { ...current, hidden: true });
}
