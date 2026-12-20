/**
 * Cross-object checks for native MNX performers that JSON Schema cannot
 * express: part and measure references, the instrument-change order, and the
 * encoder guarantee that a switching performer's inactive parts are silent.
 */

import type { Root as RawScore } from "@viritura/core/raw";

interface PerformerValidationError {
  pointer: string;
  message: string;
  keyword: string;
}

type Position = readonly [number, number];

function compare(a: { measure: number; position: Position }, b: { measure: number; position: Position }): number {
  return a.measure - b.measure || a.position[0] * b.position[1] - b.position[0] * a.position[1];
}

function hasSoundingContent(content: unknown): boolean {
  if (!Array.isArray(content)) return false;
  return content.some((item: unknown) => {
    if (typeof item !== "object" || item === null) return false;
    const object = item as Record<string, unknown>;
    const notes = object["notes"];
    const kitNotes = object["kitNotes"];
    if ((Array.isArray(notes) && notes.length > 0) || (Array.isArray(kitNotes) && kitNotes.length > 0)) return true;
    return hasSoundingContent(object["content"]);
  });
}

// eslint-disable-next-line complexity, max-lines-per-function -- one pass per performer mirrors the MNX rules in order; splitting would duplicate the shared measure and part lookups.
export function validatePerformers(score: RawScore): PerformerValidationError[] {
  const errors: PerformerValidationError[] = [];
  const partIndex = new Map(score.parts.flatMap((part, index) => (part.id === undefined ? [] : [[part.id, index]])));
  const measureIndex = new Map(
    score.global.measures.flatMap((measure, index) => (measure.id === undefined ? [] : [[measure.id, index]])),
  );
  const membership = new Map<string, number[]>();
  score.performers?.forEach((performer, performerIndex) => {
    for (const part of performer.parts) membership.set(part, [...(membership.get(part) ?? []), performerIndex]);
  });

  score.performers?.forEach((performer, performerIndex) => {
    const pointer = `/performers/${performerIndex}`;
    performer.parts.forEach((part, index) => {
      if (!partIndex.has(part)) {
        errors.push({
          pointer: `${pointer}/parts/${index}`,
          message: `must reference a part ('${part}' was not found)`,
          keyword: "reference",
        });
      }
    });
    const changes = performer.instrumentChanges;
    if (!changes) return;
    performer.parts.forEach((part, index) => {
      if ((membership.get(part) ?? []).length > 1) {
        errors.push({
          pointer: `${pointer}/parts/${index}`,
          message: `belongs to a performer with instrument changes and must not belong to another performer ('${part}')`,
          keyword: "exclusivePerformer",
        });
      }
    });

    const located: { measure: number; position: Position; part: string }[] = [];
    let previous: { measure: number; position: Position } | undefined;
    changes.forEach((change, index) => {
      const changePointer = `${pointer}/instrumentChanges/${index}`;
      if (!performer.parts.includes(change.part)) {
        errors.push({
          pointer: `${changePointer}/part`,
          message: `must be one of the performer's parts ('${change.part}' is not listed)`,
          keyword: "reference",
        });
      }
      const measure = measureIndex.get(change.location.measure);
      if (measure === undefined) {
        errors.push({
          pointer: `${changePointer}/location/measure`,
          message: `must reference a global measure ('${change.location.measure}' was not found)`,
          keyword: "reference",
        });
        return;
      }
      const fraction = change.location.position?.fraction;
      const numerator = fraction?.[0] ?? 0;
      const denominator = fraction?.[1] ?? 1;
      const current = { measure, position: [numerator, denominator] as const };
      if (index === 0 && (measure !== 0 || numerator !== 0)) {
        errors.push({
          pointer: `${changePointer}/location`,
          message: "the first instrument change must be at the beginning of the piece",
          keyword: "initialChange",
        });
      }
      if (previous && compare(previous, current) >= 0) {
        errors.push({
          pointer: `${changePointer}/location`,
          message: "must be later than the previous instrument change",
          keyword: "order",
        });
      }
      previous = current;
      located.push({ ...current, part: change.part });
    });

    // Measure-level check of the encoder guarantee: a part that is not active
    // at any point of a measure must not have notes in it.
    for (const part of performer.parts) {
      const index = partIndex.get(part);
      if (index === undefined) continue;
      score.parts[index]?.measures.forEach((partMeasure, measure) => {
        const activeInMeasure = located.some((change, changeIndex) => {
          if (change.part !== part) return false;
          const next = located[changeIndex + 1];
          return (
            change.measure <= measure &&
            (!next || next.measure > measure || (next.measure === measure && next.position[0] > 0))
          );
        });
        if (activeInMeasure) return;
        if (partMeasure.sequences.some((sequence) => hasSoundingContent(sequence.content))) {
          errors.push({
            pointer: `/parts/${index}/measures/${measure}`,
            message: `must not have notes while performer ${performerIndex} plays another part`,
            keyword: "inactivePart",
          });
        }
      });
    }
  });
  return errors;
}
