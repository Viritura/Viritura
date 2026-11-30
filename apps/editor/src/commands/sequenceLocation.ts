import type { PartMeasure, Score, Sequence } from "@viritura/core";

/** Resolve a part's measure for an edit command, throwing when either is missing. */
export function requirePartMeasure(score: Score, partIndex: number, measureIndex: number): PartMeasure {
  const part = score.parts[partIndex];
  if (!part) throw new Error(`Part ${partIndex} not found`);
  const partMeasure = part.measures[measureIndex];
  if (!partMeasure) throw new Error(`Measure ${measureIndex} not found`);
  return partMeasure;
}

/** Resolve an existing voice sequence for an edit command, throwing when any level is missing. */
export function requireVoiceSequence(score: Score, partIndex: number, measureIndex: number, voice: number): Sequence {
  const sequence = requirePartMeasure(score, partIndex, measureIndex).sequences[voice];
  if (!sequence) throw new Error(`Voice ${voice} not found`);
  return sequence;
}

/**
 * Return the voice sequence, first padding the measure with empty sequences
 * up to `voice`. Padded sequences are assigned `staffNumber` when given.
 */
export function ensureVoiceSequence(partMeasure: PartMeasure, voice: number, staffNumber?: number): Sequence {
  while (partMeasure.sequences.length <= voice) {
    const sequence: Sequence = { content: [] };
    if (staffNumber != null) sequence.staff = staffNumber;
    partMeasure.sequences.push(sequence);
  }
  return partMeasure.sequences[voice]!;
}
