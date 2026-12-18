import { getEventNoteheads, isRest, type NoteEvent, type Score, type Slur } from "@viritura/core";
import type { ArticulationType } from "../../commands/articulationCommands";
import { getEventPositions } from "../../commands/beatInsertion";
import { generateEventId } from "../../commands/noteCommands";
import { resolveVoiceTarget, type VoiceTarget } from "../../voiceLanes";
import type { RhythmSource } from "../../store/noteInputStore";
import type { PositionedRhythmSlot } from ".";

export interface RhythmCopyOptions {
  articulations: boolean;
  dynamics: boolean;
  slurs: boolean;
}

interface Destination {
  partIndex: number;
  voice: number;
  lane: VoiceTarget;
}

interface PendingSlur {
  measureIndex: number;
  beatPosition: number;
  destinationId: string;
  partIndex: number;
  lane: VoiceTarget;
  sourceId: string | undefined;
}

export interface RhythmMarkingCopy {
  apply(draft: Score, note: PositionedRhythmSlot, target: Destination): void;
  commit(): void;
  startMeasure: number | undefined;
}

// Each selected source has its own identity. Re-selecting it or disabling slur
// copying drops pending spans without adding editor-session data to the score.
const pendingBySource = new WeakMap<RhythmSource, Map<string, PendingSlur[]>>();
const ARTICULATIONS = [
  "staccato",
  "staccatissimo",
  "staccatissimoWedge",
  "spiccato",
  "accent",
  "tenuto",
  "strongAccent",
  "softAccent",
  "stress",
  "unstress",
] as const satisfies readonly ArticulationType[];

function sameBeat(a: number, b: number): boolean {
  return Math.abs(a - b) < 1e-6;
}

export function rhythmEventAt(score: Score, partIndex: number, measure: number, voice: number, beat: number) {
  const sequence = score.parts[partIndex]?.measures[measure]?.sequences[voice];
  return sequence && getEventPositions(sequence).find((event) => sameBeat(event.beatPosition, beat))?.event;
}

function copyArticulations(source: NoteEvent, destination: NoteEvent): void {
  const markings = source.markings;
  if (!markings) return;
  for (const articulation of ARTICULATIONS) {
    const marking = markings[articulation];
    if (marking && !destination.markings?.[articulation]) {
      (destination.markings ??= {})[articulation] = { ...marking };
    }
  }
}

function copyDynamic(
  original: Score,
  draft: Score,
  source: RhythmSource,
  { measureIndex, beatPosition, slot }: PositionedRhythmSlot,
  target: Destination,
  written: NoteEvent,
): void {
  const sourceMeasure = original.parts[source.partIndex]?.measures[measureIndex];
  const destinationPart = draft.parts[target.partIndex];
  const destinationMeasure = destinationPart?.measures[measureIndex];
  const destinationSequence = destinationMeasure?.sequences[target.voice];
  if (!sourceMeasure?.dynamics || !destinationPart || !destinationMeasure || !destinationSequence) return;

  const atOnset = ({ position }: { position: { fraction: readonly [number, number] } }) =>
    sameBeat((4 * position.fraction[0]) / position.fraction[1], beatPosition);
  const sourceStaff = slot.event.staff ?? source.staffIndex + 1;
  const sourceVoice = slot.sourceVoice;
  const candidates = sourceMeasure.dynamics.filter(
    (mark) => mark.type !== "gradual" && (mark.staff ?? 1) === sourceStaff && atOnset(mark),
  );
  const marking =
    candidates.find((candidate) => candidate.voice !== undefined && candidate.voice === sourceVoice) ??
    candidates.find((candidate) => candidate.voice === undefined);
  if (!marking) return;

  const staff = written.staff ?? destinationSequence.staff ?? 1;
  const voice = marking.voice !== undefined ? (destinationSequence.voice ?? `v${target.voice + 1}`) : undefined;
  if (
    destinationMeasure.dynamics?.some(
      (existing) =>
        existing.type !== "gradual" &&
        (existing.staff ?? 1) === staff &&
        atOnset(existing) &&
        (voice === undefined || existing.voice === undefined || existing.voice === voice),
    )
  )
    return;

  const copied = structuredClone(marking);
  copied.id = generateEventId();
  delete copied.visuallyContinues;
  delete copied.manualOffset;
  delete copied.avoidCollisions;
  delete copied.staff;
  delete copied.voice;
  if ((destinationPart.staves ?? 1) > 1 || staff > 1) copied.staff = staff;
  if (voice !== undefined) copied.voice = voice;
  (destinationMeasure.dynamics ??= []).push(copied);
}

function sameLane(a: VoiceTarget, b: VoiceTarget): boolean {
  if (typeof a === "number" || typeof b === "number") return a === b;
  return a.staff === b.staff && a.lane === b.lane;
}

function attachSlur(start: NoteEvent, end: NoteEvent, endId: string, template: Slur): boolean {
  if (start.slurs?.some((slur) => slur.target === endId)) return false;
  const slur: Slur = { target: endId };
  if (template.lineType) slur.lineType = template.lineType;
  // Preserve chord endpoint intent without copying source note IDs or engraving overrides.
  if (template.startNote) slur.startNote = getEventNoteheads(start)[0]?.id;
  if (template.endNote) slur.endNote = getEventNoteheads(end)[0]?.id;
  (start.slurs ??= []).push(slur);
  return true;
}

function completePendingSlur(
  draft: Score,
  start: PendingSlur,
  end: PendingSlur,
  written: NoteEvent,
  sourceAt: (measure: number, beat: number) => NoteEvent | undefined,
): boolean {
  if (start.partIndex !== end.partIndex || !sameLane(start.lane, end.lane)) return false;
  if (
    start.measureIndex > end.measureIndex ||
    (start.measureIndex === end.measureIndex && start.beatPosition >= end.beatPosition)
  )
    return false;
  const source = sourceAt(start.measureIndex, start.beatPosition);
  if (!source || source.id !== start.sourceId) return false;
  const template = source.slurs?.find((slur) => slur.target === end.sourceId);
  if (!template) return false;

  // Verify the exact written start still exists after edits or undo.
  const sequences = draft.parts[start.partIndex]?.measures[start.measureIndex]?.sequences ?? [];
  const voice = resolveVoiceTarget(sequences, start.lane);
  if (voice === undefined) return false;
  const prior = rhythmEventAt(draft, start.partIndex, start.measureIndex, voice, start.beatPosition);
  return prior?.id === start.destinationId && attachSlur(prior, written, end.destinationId, template);
}

export function beginMarkingCopy(
  original: Score,
  source: RhythmSource,
  options: RhythmCopyOptions,
  sourceAt: (measure: number, beat: number) => NoteEvent | undefined,
): RhythmMarkingCopy {
  const pending = options.slurs ? pendingBySource.get(source) : undefined;
  const staged = new Map<string, PendingSlur[]>();
  const copy: RhythmMarkingCopy = {
    startMeasure: undefined,
    apply(draft, note, target) {
      const { measureIndex, beatPosition, slot } = note;
      const destination = rhythmEventAt(draft, target.partIndex, measureIndex, target.voice, beatPosition);
      if (!destination || isRest(destination)) throw new Error("Could not locate the note for copied markings");
      if (options.articulations) copyArticulations(slot.event, destination);
      if (options.dynamics) copyDynamic(original, draft, source, note, target, destination);
      if (!options.slurs || !destination.id) return;

      const location = {
        measureIndex,
        beatPosition,
        sourceId: slot.event.id,
        destinationId: destination.id,
        partIndex: target.partIndex,
        lane: target.lane,
      };
      const { sourceId } = location;
      if (sourceId) {
        const starts = staged.get(sourceId) ?? pending?.get(sourceId) ?? [];
        for (const start of starts) {
          if (completePendingSlur(draft, start, location, destination, sourceAt)) {
            copy.startMeasure = Math.min(copy.startMeasure ?? start.measureIndex, start.measureIndex);
          }
        }
      }

      for (const slur of slot.event.slurs ?? []) {
        const starts = staged.get(slur.target) ?? pending?.get(slur.target) ?? [];
        const otherStarts = starts.filter(
          (start) =>
            !(
              start.partIndex === target.partIndex &&
              sameLane(start.lane, target.lane) &&
              start.measureIndex === measureIndex &&
              sameBeat(start.beatPosition, beatPosition)
            ),
        );
        staged.set(slur.target, [...otherStarts, location]);
      }
    },
    commit() {
      if (!staged.size) return;
      const entries = pending ?? new Map<string, PendingSlur[]>();
      for (const [end, starts] of staged) entries.set(end, starts);
      pendingBySource.set(source, entries);
    },
  };
  return copy;
}
