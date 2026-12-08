import {
  calculateHarpPedalSolutions,
  partHasHarpSegment,
  walkSequenceEvents,
  type HarpPedalCalculation,
  type HarpPedalSolution,
  type HarpPedalSolutionKind,
  type NoteEvent,
  type Score,
} from "@viritura/core";
import { applyHarpPedalSolution, calculateHarpPedals } from "../harpPedals";
import { measureReference, resolveMeasureRange } from "./measureReferences";

const SOLUTION_KINDS: readonly HarpPedalSolutionKind[] = ["no-respelling", "suggest-respelling", "maximum-respell"];

interface HarpPartTarget {
  partIndex: number;
  partId: string;
}

interface LocatedEvent {
  measureIndex: number;
  voice: number;
  event: NoteEvent;
}

function readHarpPart(score: Score, input: Record<string, unknown>): HarpPartTarget {
  if (typeof input.partId !== "string" || input.partId.length === 0) {
    throw new Error("partId must be a non-empty part ID string.");
  }
  const partIndex = score.parts.findIndex((part) => part.id === input.partId);
  const part = score.parts[partIndex];
  if (!part) throw new Error(`Unknown partId: ${input.partId}`);
  if (!partHasHarpSegment(part)) throw new Error(`Part ${input.partId} is not a pedal harp.`);
  return { partIndex, partId: input.partId };
}

function locateEvents(score: Score, partIndex: number): Map<string, LocatedEvent> {
  const located = new Map<string, LocatedEvent>();
  score.parts[partIndex]!.measures.forEach((measure, measureIndex) => {
    measure.sequences.forEach((sequence, voice) => {
      for (const { event } of walkSequenceEvents(sequence.content)) {
        if (event.id) located.set(event.id, { measureIndex, voice, event });
      }
    });
  });
  return located;
}

function describeSolution(
  score: Score,
  solution: HarpPedalSolution,
  range: { start: number; end: number },
  events: Map<string, LocatedEvent>,
): Record<string, unknown> {
  const inRange = (measureIndex: number) => measureIndex >= range.start && measureIndex <= range.end;
  const spellingEdits = solution.spellingEdits.flatMap((edit) => {
    const located = events.get(edit.eventId);
    if (!located || !inRange(located.measureIndex)) return [];
    const note = located.event.notes?.[edit.noteIndex];
    return [
      {
        ...measureReference(score, located.measureIndex),
        voice: located.voice,
        eventId: edit.eventId,
        noteIndex: edit.noteIndex,
        noteId: note?.id ?? null,
        oldPitch: note?.pitch ?? null,
        newPitch: edit.pitch,
      },
    ];
  });
  return {
    kind: solution.kind,
    settingChanges: solution.settingChanges,
    pedalMovements: solution.pedalMovements,
    totalSettings: solution.settings.length,
    totalSpellingEdits: solution.spellingEdits.length,
    settings: solution.settings
      .filter((setting) => inRange(setting.measureIndex))
      .map((setting) => ({
        ...measureReference(score, setting.measureIndex),
        fraction: setting.fraction,
        tuning: setting.tuning,
      })),
    spellingEdits,
  };
}

function existingSettings(score: Score, partIndex: number, range: { start: number; end: number }) {
  return score.parts[partIndex]!.measures.flatMap((measure, measureIndex) =>
    measureIndex < range.start || measureIndex > range.end
      ? []
      : (measure.harpPedals ?? []).map((setting) => ({
          ...measureReference(score, measureIndex),
          id: setting.id,
          source: setting.source ?? "manual",
          fraction: setting.position.fraction,
          tuning: setting.tuning,
        })),
  );
}

/** Run the solver off the main thread when a worker is available, as the editor's calculator does. */
async function solve(score: Score, partIndex: number): Promise<HarpPedalCalculation> {
  if (typeof Worker === "undefined") return calculateHarpPedalSolutions(score, partIndex);
  return calculateHarpPedals(score, partIndex, new AbortController().signal);
}

export async function reportHarpPedalSolutions(score: Score, args: unknown): Promise<Record<string, unknown>> {
  const input = isObject(args) ? args : {};
  const { partIndex, partId } = readHarpPart(score, input);
  const { startMeasure, endMeasure } = resolveMeasureRange(score, input, score.global.measures.length);
  const range = { start: startMeasure - 1, end: endMeasure - 1 };
  const calculation = await solve(score, partIndex);
  const events = locateEvents(score, partIndex);
  return {
    partId,
    partIndex,
    startMeasure,
    endMeasure,
    error: calculation.error ?? null,
    existingSettings: existingSettings(score, partIndex, range),
    solutions: calculation.solutions.map((solution) => describeSolution(score, solution, range, events)),
  };
}

export interface PreparedHarpPedalSolution {
  score: Score;
  summary: string;
  kind: HarpPedalSolutionKind;
  settingCount: number;
  spellingEditCount: number;
}

/** Recalculate on the current score and apply one solution exactly as the editor's calculator dialog does. */
export function prepareHarpPedalSolution(score: Score, args: unknown): PreparedHarpPedalSolution {
  const input = isObject(args) ? args : {};
  const { partIndex, partId } = readHarpPart(score, input);
  if (!SOLUTION_KINDS.includes(input.kind as HarpPedalSolutionKind)) {
    throw new Error(`kind must be one of ${SOLUTION_KINDS.join(", ")}.`);
  }
  const kind = input.kind as HarpPedalSolutionKind;
  const calculation = calculateHarpPedalSolutions(score, partIndex);
  const solution = calculation.solutions.find((candidate) => candidate.kind === kind);
  if (!solution) {
    const available = calculation.solutions.map((candidate) => candidate.kind).join(", ") || "none";
    throw new Error(
      `The solver did not return a ${kind} solution (available: ${available}).` +
        (calculation.error ? ` ${calculation.error}` : ""),
    );
  }
  const name = score.parts[partIndex]!.name || partId;
  return {
    score: applyHarpPedalSolution(score, partIndex, solution),
    summary:
      `Apply ${kind} harp pedals to ${name}: ${String(solution.settings.length)} calculated settings, ` +
      `${String(solution.spellingEdits.length)} respellings`,
    kind,
    settingCount: solution.settings.length,
    spellingEditCount: solution.spellingEdits.length,
  };
}

function isObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}
