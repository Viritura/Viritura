import type { Duration, Note, NoteEvent, Score, SequenceContent, Tuplet } from "@viritura/core";
import { isRest, measureBeats, resolvePartDisplayNames } from "@viritura/core";
import { beatPositionToFraction } from "../../app/timedAnnotationPosition";
import { advanceCursor, getActiveTimeSignature } from "../../commands/cursorCommands";
import { addNote, durationToBeats, sequenceContentBeats, type AddNoteParams } from "../../commands/noteCommands";
import { insertTupletAt } from "../../commands/tupletCommands";
import type { RhythmSource } from "../../store/noteInputStore";
import type { VoiceTarget } from "../../voiceLanes";
import { beginMarkingCopy, rhythmEventAt, type RhythmCopyOptions, type RhythmMarkingCopy } from "./copyMarkings";

export type { RhythmCopyOptions, RhythmMarkingCopy } from "./copyMarkings";

const EPSILON = 1e-6;

export interface RhythmSlot {
  duration: Duration;
  realBeats: number;
  event: NoteEvent;
  sourceVoice?: string;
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

function findTupletSlot(
  tuplet: Tuplet,
  startBeat: number,
  beatPosition: number,
  sourceVoice?: string,
): RhythmSlotResult {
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
          realBeats,
          event: item,
          sourceVoice,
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
  const sourceVoice =
    sequence.voice ?? `v${score.parts[source.partIndex]!.measures[measureIndex]!.sequences.indexOf(sequence) + 1}`;

  let position = 0;
  for (const item of sequence.content) {
    const realBeats = sequenceContentBeats(item);
    if (item.type === "event" && exact(position, beatPosition)) {
      return { kind: "slot", slot: { duration: item.duration, realBeats, event: item, sourceVoice } };
    }
    if (item.type === "tuplet" && beatPosition >= position - EPSILON && beatPosition < position + realBeats - EPSILON) {
      return findTupletSlot(item, position, beatPosition, sourceVoice);
    }
    if (beatPosition > position + EPSILON && beatPosition < position + realBeats - EPSILON) {
      return { kind: "not-at-boundary" };
    }
    position += realBeats;
  }
  return { kind: "exhausted" };
}

export function createRhythmMarkingCopy(score: Score, source: RhythmSource, options: RhythmCopyOptions | undefined) {
  if (!options || !(options.articulations || options.dynamics || options.slurs)) return undefined;
  return beginMarkingCopy(score, source, options, (measure, beat) => {
    const resolved = resolveRhythmSlot(score, source, measure, beat);
    return resolved.kind === "slot" ? resolved.slot.event : undefined;
  });
}

export interface PositionedRhythmSlot {
  measureIndex: number;
  beatPosition: number;
  slot: RhythmSlot;
}

function tiedTargets(notes: NonNullable<NoteEvent["notes"]>): Set<string> {
  return new Set(notes.flatMap((note) => (note.ties ?? []).flatMap((tie) => (tie.target ? [tie.target] : []))));
}

/** Find the next pitch slot and its contiguous tie continuations. */
export function resolveRhythmEntry(
  score: Score,
  source: RhythmSource,
  measureIndex: number,
  beatPosition: number,
  pitched: boolean,
) {
  let position = { measureIndex, beatPosition, partIndex: source.partIndex };
  let resolved = resolveRhythmSlot(score, source, measureIndex, beatPosition);
  while (pitched && position.measureIndex < score.global.measures.length) {
    const sequence = sequenceForSource(score, source, position.measureIndex);
    const wholeBarRest = exact(position.beatPosition, 0) && sequence?.fullMeasure && sequence.content.length === 0;
    const restBeats = wholeBarRest
      ? measureBeats(getActiveTimeSignature(score, position.measureIndex))
      : resolved.kind === "slot" && isRest(resolved.slot.event)
        ? resolved.slot.realBeats
        : 0;
    if (restBeats <= 0) break;
    position = advanceCursor(score, position, restBeats);
    resolved = resolveRhythmSlot(score, source, position.measureIndex, position.beatPosition);
  }
  if (resolved.kind !== "slot") return { ...resolved, ...position };

  const first = { ...position, slot: resolved.slot };
  const continuations: PositionedRhythmSlot[] = [];
  let targets = pitched ? tiedTargets(first.slot.event.notes ?? []) : new Set<string>();
  while (targets.size > 0 && resolved.slot.realBeats > 0) {
    position = advanceCursor(score, position, resolved.slot.realBeats);
    const next = resolveRhythmSlot(score, source, position.measureIndex, position.beatPosition);
    if (next.kind !== "slot") break;
    const incoming = next.slot.event.notes?.filter((note) => note.id && targets.has(note.id));
    if (!incoming?.length) break;
    continuations.push({ ...position, slot: next.slot });
    targets = tiedTargets(incoming);
    resolved = next;
  }
  return { kind: "slot" as const, ...first, continuations };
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
    const showStaff = Math.max(part.staves ?? 1, staves.at(-1)?.staffNumber ?? 1) > 1;
    const name = displayName?.displayName ?? `Part ${partIndex + 1}`;
    for (const { staffNumber, voices } of staves) {
      const showVoice = voices > 1;
      for (let voice = 1; voice <= Math.min(4, voices); voice++) {
        const source: RhythmSource = { partIndex, staffIndex: staffNumber - 1, voice: voice as RhythmSource["voice"] };
        const location = [showStaff ? `Staff ${staffNumber}` : "", showVoice ? `Voice ${voice}` : ""]
          .filter(Boolean)
          .join(", ");
        options.push({
          value: `${partIndex}:${staffNumber - 1}:${voice}`,
          label: location ? `${name} (${location})` : name,
          triggerLabel: [
            displayName?.displayShortName ?? `Part ${partIndex + 1}`,
            showStaff ? `S${staffNumber}` : "",
            showVoice ? `V${voice}` : "",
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

  insertTupletAt(
    score,
    { measureIndex, ...target, beatPosition: startBeat },
    {
      type: "tuplet",
      inner: tuplet.inner,
      outer: tuplet.outer,
      content: tuplet.content.flatMap((item): SequenceContent[] => {
        if (item.type === "event") return [{ type: "event", duration: { ...item.duration }, rest: {} }];
        if (item.type === "space") return [item];
        const beats = sequenceContentBeats(item);
        return beats > 0 ? [{ type: "space", duration: beatPositionToFraction(beats) }] : [];
      }),
    },
  );
}

/** Write the source's exact note values and link the newly written pitches, not the source IDs. */
export function writeRhythmNotes(
  draft: Score,
  slots: readonly PositionedRhythmSlot[],
  target: Pick<AddNoteParams, "partIndex" | "pitch" | "staffNumber">,
  voiceAt: (measureIndex: number) => number,
  lane: VoiceTarget,
  copy?: RhythmMarkingCopy,
): void {
  let previous: Note | undefined;
  for (const { measureIndex, beatPosition, slot } of slots) {
    const voice = voiceAt(measureIndex);
    if (slot.tuplet)
      mirrorTupletAt(
        draft,
        { partIndex: target.partIndex, voice },
        measureIndex,
        slot.tuplet.container,
        slot.tuplet.startBeat,
      );
    addNote(draft, { ...target, measureIndex, voice, beatPosition, duration: slot.duration });
    copy?.apply(draft, { measureIndex, beatPosition, slot }, { partIndex: target.partIndex, voice, lane });
    if (slots.length === 1) continue;
    const written = rhythmEventAt(draft, target.partIndex, measureIndex, voice, beatPosition)?.notes?.[0];
    if (!written?.id) throw new Error("Could not locate the written note for the copied tie");
    if (previous) previous.ties = [{ target: written.id }];
    previous = written;
  }
}
