import type { Duration, Score, Tuplet } from "@viritura/core";
import { isRest, resolvePartDisplayNames } from "@viritura/core";
import { durationToBeats, sequenceContentBeats } from "../../commands/noteCommands";
import { createTuplet } from "../../commands/tupletCommands";
import type { RhythmSource } from "../../store/noteInputStore";

const EPSILON = 1e-6;

export interface RhythmSlot {
  duration: Duration;
  isRest: boolean;
  realBeats: number;
  tuplet?: {
    container: Tuplet;
    startBeat: number;
    eventIndex: number;
  };
}

export type RhythmSlotResult = { kind: "slot"; slot: RhythmSlot } | { kind: "not-at-boundary" } | { kind: "exhausted" };

function sequenceForSource(score: Score, source: RhythmSource, measureIndex: number) {
  const sequences = score.parts[source.partIndex]?.measures[measureIndex]?.sequences;
  if (!sequences) return undefined;
  const hasStaffNumbers = sequences.some((sequence) => sequence.staff !== undefined);
  if (!hasStaffNumbers) return source.staffIndex === 0 ? sequences[source.voice - 1] : undefined;
  return sequences.filter((sequence) => sequence.staff === source.staffIndex + 1)[source.voice - 1];
}

function exact(value: number, target: number): boolean {
  return Math.abs(value - target) < EPSILON;
}

function findTupletSlot(tuplet: Tuplet, startBeat: number, beatPosition: number): RhythmSlotResult {
  const innerBeats = tuplet.inner.multiple * durationToBeats(tuplet.inner.duration);
  const outerBeats = tuplet.outer.multiple * durationToBeats(tuplet.outer.duration);
  const scale = innerBeats > 0 ? outerBeats / innerBeats : 1;
  let position = startBeat;
  for (let index = 0; index < tuplet.content.length; index++) {
    const item = tuplet.content[index]!;
    const realBeats = sequenceContentBeats(item) * scale;
    if (item.type === "event" && exact(position, beatPosition)) {
      return {
        kind: "slot",
        slot: {
          duration: item.duration,
          isRest: isRest(item),
          realBeats,
          tuplet: { container: tuplet, startBeat, eventIndex: index },
        },
      };
    }
    if (beatPosition > position + EPSILON && beatPosition < position + realBeats - EPSILON) {
      return { kind: "not-at-boundary" };
    }
    position += realBeats;
  }
  return { kind: "not-at-boundary" };
}

/** Resolve the selected source's metrical event at an exact score position. */
export function resolveRhythmSlot(
  score: Score,
  source: RhythmSource,
  measureIndex: number,
  beatPosition: number,
): RhythmSlotResult {
  const sequence = sequenceForSource(score, source, measureIndex);
  if (!sequence) return { kind: "exhausted" };

  let position = 0;
  for (const item of sequence.content) {
    const realBeats = sequenceContentBeats(item);
    if (item.type === "event" && exact(position, beatPosition)) {
      return { kind: "slot", slot: { duration: item.duration, isRest: isRest(item), realBeats } };
    }
    if (item.type === "tuplet" && beatPosition >= position - EPSILON && beatPosition < position + realBeats - EPSILON) {
      return findTupletSlot(item, position, beatPosition);
    }
    if (beatPosition > position + EPSILON && beatPosition < position + realBeats - EPSILON) {
      return { kind: "not-at-boundary" };
    }
    position += realBeats;
  }
  return { kind: "exhausted" };
}

export interface RhythmSourceOption {
  value: string;
  label: string;
  triggerLabel: string;
  source: RhythmSource;
}

interface StaffVoices {
  staffNumber: number;
  voices: number;
}

type PartMeasures = Score["parts"][number]["measures"];

function partStaffVoices(measures: PartMeasures): StaffVoices[] {
  const sequences = measures.flatMap((measure) => measure.sequences);
  const hasStaffNumbers = sequences.some((sequence) => sequence.staff !== undefined);
  const staffNumbers =
    sequences.length === 0
      ? []
      : hasStaffNumbers
        ? [...new Set(sequences.map((sequence) => sequence.staff ?? 1))].sort((a, b) => a - b)
        : [1];
  return staffNumbers.map((staffNumber) => ({
    staffNumber,
    voices: hasStaffNumbers
      ? Math.max(
          ...measures.map((measure) => measure.sequences.filter((sequence) => sequence.staff === staffNumber).length),
        )
      : Math.max(...measures.map((measure) => measure.sequences.length)),
  }));
}

function sameOptions(a: readonly RhythmSourceOption[], b: readonly RhythmSourceOption[]): boolean {
  return (
    a.length === b.length &&
    a.every(
      (option, index) =>
        option.value === b[index]!.value &&
        option.label === b[index]!.label &&
        option.triggerLabel === b[index]!.triggerLabel,
    )
  );
}

/** Note edits replace the score, but rarely change part names or staff and voice counts. */
export function createRhythmSourceOptionsSelector(): (score: Score | null) => RhythmSourceOption[] {
  let previousScore: Score | null = null;
  let options: RhythmSourceOption[] = [];
  return (score) => {
    if (score === previousScore) return options;
    previousScore = score;
    const next = score ? rhythmSourceOptions(score) : [];
    if (!sameOptions(next, options)) options = next;
    return options;
  };
}

export function rhythmSourceOptions(score: Score): RhythmSourceOption[] {
  const options: RhythmSourceOption[] = [];
  const displayNames = resolvePartDisplayNames(
    score.parts.map((part, index) => ({
      ...part,
      name: part.name || `Part ${index + 1}`,
    })),
  );
  for (let partIndex = 0; partIndex < score.parts.length; partIndex++) {
    const part = score.parts[partIndex]!;
    const displayName = displayNames[partIndex];
    const staves = partStaffVoices(part.measures);
    for (const { staffNumber, voices } of staves) {
      for (let voice = 1; voice <= Math.min(4, voices); voice++) {
        const source: RhythmSource = { partIndex, staffIndex: staffNumber - 1, voice: voice as RhythmSource["voice"] };
        options.push({
          value: `${partIndex}:${staffNumber - 1}:${voice}`,
          label: `${displayName?.displayName ?? `Part ${partIndex + 1}`} — Staff ${staffNumber}, Voice ${voice}`,
          triggerLabel: [
            displayName?.displayShortName ?? `Part ${partIndex + 1}`,
            staves.length > 1 ? `S${staffNumber}` : "",
            voices > 1 ? `V${voice}` : "",
          ]
            .filter(Boolean)
            .join(" "),
          source,
        });
      }
    }
  }
  return options;
}

/** Create a matching empty tuplet on a target timeline before its first locked slot is entered. */
export function mirrorTupletAt(
  score: Score,
  target: { partIndex: number; voice: number },
  measureIndex: number,
  tuplet: Tuplet,
  startBeat: number,
): void {
  const sequence = score.parts[target.partIndex]?.measures[measureIndex]?.sequences[target.voice];
  if (!sequence) return;

  let position = 0;
  for (const item of sequence.content) {
    if (item.type === "tuplet" && exact(position, startBeat)) return;
    position += sequenceContentBeats(item);
  }

  createTuplet(score, {
    measureIndex,
    partIndex: target.partIndex,
    voice: target.voice,
    beatPosition: startBeat,
    tupletNumber: tuplet.inner.multiple,
    outerMultiple: tuplet.outer.multiple,
    baseDuration: tuplet.inner.duration,
  });
  const created = score.parts[target.partIndex]?.measures[measureIndex]?.sequences[target.voice]?.content.find(
    (item, index, content) =>
      item.type === "tuplet" &&
      exact(
        content.slice(0, index).reduce((sum, prior) => sum + sequenceContentBeats(prior), 0),
        startBeat,
      ),
  );
  if (!created || created.type !== "tuplet") return;
  for (let index = 0; index < created.content.length; index++) {
    const sourceEvent = tuplet.content[index];
    if (sourceEvent?.type !== "event") continue;
    created.content[index] = { type: "event", duration: { ...sourceEvent.duration }, rest: {} };
  }
}
