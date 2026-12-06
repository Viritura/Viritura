import type { Score, ScorePatch } from "@viritura/core";

function sameValue(left: unknown, right: unknown): boolean {
  return JSON.stringify(canonicalize(left)) === JSON.stringify(canonicalize(right));
}

function canonicalize(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonicalize);
  if (value === null || typeof value !== "object") return value;
  return Object.fromEntries(
    Object.entries(value)
      .sort(([leftKey], [rightKey]) => leftKey.localeCompare(rightKey))
      .map(([key, child]) => [key, canonicalize(child)]),
  );
}

function without<T extends object, K extends keyof T>(value: T, key: K): Omit<T, K> {
  const { [key]: _ignored, ...rest } = value;
  return rest;
}

/**
 * Convert content-only updates to existing voices into bounded score patches.
 * Structural or attribute changes return undefined so callers can use the
 * established full-score load path without risking a partial application.
 */
export function diffRemoteScoreContent(previous: Score, next: Score): ScorePatch[] | undefined {
  if (
    previous.parts.length !== next.parts.length ||
    previous.global.measures.length !== next.global.measures.length ||
    !sameValue(previous.global, next.global) ||
    !sameValue(without(previous, "parts"), without(next, "parts"))
  ) {
    return undefined;
  }

  const patches: ScorePatch[] = [];
  for (let partIndex = 0; partIndex < previous.parts.length; partIndex++) {
    const previousPart = previous.parts[partIndex]!;
    const nextPart = next.parts[partIndex]!;
    if (
      !previousPart.id ||
      previousPart.id !== nextPart.id ||
      previousPart.measures.length !== nextPart.measures.length ||
      !sameValue(without(previousPart, "measures"), without(nextPart, "measures"))
    ) {
      return undefined;
    }

    for (let measureIndex = 0; measureIndex < previousPart.measures.length; measureIndex++) {
      const previousMeasure = previousPart.measures[measureIndex]!;
      const nextMeasure = nextPart.measures[measureIndex]!;
      if (
        previousMeasure.sequences.length !== nextMeasure.sequences.length ||
        !sameValue(without(previousMeasure, "sequences"), without(nextMeasure, "sequences"))
      ) {
        return undefined;
      }

      for (let voice = 0; voice < previousMeasure.sequences.length; voice++) {
        const previousSequence = previousMeasure.sequences[voice]!;
        const nextSequence = nextMeasure.sequences[voice]!;
        const fullMeasureWasRemovedByContent =
          nextSequence.content.length > 0 && nextSequence.fullMeasure === undefined;
        if (
          !sameValue(without(previousSequence, "content"), without(nextSequence, "content")) &&
          !fullMeasureWasRemovedByContent
        ) {
          return undefined;
        }
        if (!sameValue(previousSequence.content, nextSequence.content)) {
          patches.push({
            kind: "setSequenceContent",
            sequencePath: { partId: previousPart.id, measureIndex, voice },
            content: nextSequence.content,
          });
        }
      }
    }
  }
  return patches.length > 0 ? patches : undefined;
}
