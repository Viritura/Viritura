import type { Root as RawScore } from "@viritura/core/raw";

interface MultimeasureRestValidationError {
  pointer: string;
  message: string;
  keyword: string;
}

interface IndexedMultimeasureRest {
  index: number;
  start: number;
  duration: number;
}

/** Validate score-level multimeasure-rest ranges against global measures. */
export function validateMultimeasureRests(score: RawScore): MultimeasureRestValidationError[] {
  const errors: MultimeasureRestValidationError[] = [];
  const measureIndices = new Map(
    score.global.measures.flatMap((measure, index) =>
      measure.id === undefined ? [] : [[measure.id, index] as const],
    ),
  );

  score.scores?.forEach((definition, scoreIndex) => {
    const previousRanges: IndexedMultimeasureRest[] = [];
    definition.multimeasureRests?.forEach((rest, restIndex) => {
      const pointer = `/scores/${scoreIndex}/multimeasureRests/${restIndex}`;
      const start = measureIndices.get(rest.start);
      if (start === undefined) {
        errors.push({
          pointer: `${pointer}/start`,
          message: `must reference a global measure ('${rest.start}' was not found)`,
          keyword: "reference",
        });
        return;
      }

      if (rest.duration > score.global.measures.length - start) {
        errors.push({
          pointer: `${pointer}/duration`,
          message: "must not extend past the last global measure",
          keyword: "range",
        });
      }

      const overlappingRange = previousRanges.find((previous) =>
        previous.start <= start
          ? previous.duration > start - previous.start
          : rest.duration > previous.start - start,
      );
      if (overlappingRange) {
        errors.push({
          pointer,
          message: `overlaps multimeasure rest at index ${overlappingRange.index}`,
          keyword: "overlap",
        });
      }

      previousRanges.push({ index: restIndex, start, duration: rest.duration });
    });
  });

  return errors;
}
