import {
  DURATION_BEATS,
  isRest,
  reduceFraction,
  type Duration,
  type NoteEvent,
  type Score,
  type Space,
} from "@viritura/core";
import { beatsToDuration } from "../commands/noteCommands";
import { resolveTargetContent, targetContentSlot } from "./contentTarget";
import { produce } from "./scoreClone";

export const HIDDEN_REST_ID_PREFIX = "__viritura_hidden_space_";

export interface HiddenRestTarget {
  partIndex: number;
  measureIndex: number;
  sequenceIndex: number;
  eventIndex: number;
  tupletIndex?: number;
  contentPath?: readonly number[];
}

const HIDDEN_REST_SCOPE = { nested: true } as const;

function replaceSelectedContent(score: Score, target: HiddenRestTarget, replacement: NoteEvent | Space): Score {
  return produce(score, (draft) => {
    const sequence = draft.parts[target.partIndex]?.measures[target.measureIndex]?.sequences[target.sequenceIndex];
    const slot = sequence ? targetContentSlot(sequence, target, HIDDEN_REST_SCOPE) : null;
    if (slot) slot.content[slot.index] = replacement;
  });
}

function durationToFraction(duration: Duration): [number, number] {
  const dots = duration.dots ?? 0;
  const denominator = 2 ** dots;
  const dotMultiplier = 2 ** (dots + 1) - 1;
  const wholeNotes = (DURATION_BEATS[duration.base] * dotMultiplier) / (4 * denominator);
  let fractionDenominator = 1;
  while (!Number.isInteger(wholeNotes * fractionDenominator)) fractionDenominator *= 2;
  return reduceFraction(Math.round(wholeNotes * fractionDenominator), fractionDenominator);
}

export function fractionToDuration(fraction: readonly [number, number]): Duration | null {
  if (fraction[1] <= 0) return null;
  return beatsToDuration((fraction[0] / fraction[1]) * 4);
}

export function restMetadataLosses(event: NoteEvent): string[] {
  const losses: string[] = [];
  if (event.id !== undefined) losses.push("identifier");
  if (event.rest?.staffPosition !== undefined) losses.push("staff position");
  if (event.staff !== undefined) losses.push("staff assignment");
  if (event.stemDirection !== undefined) losses.push("stem direction");
  if (event.slurs?.length) losses.push("slurs");
  if (event.glissandos?.length) losses.push("glissandos");
  if (event.markings !== undefined) losses.push("markings");
  if (event.fermata !== undefined) losses.push("fermata");
  if (event.lyrics !== undefined) losses.push("lyrics");
  return losses;
}

export function hiddenRestPlaceholderSuffix(
  target: Pick<HiddenRestTarget, "eventIndex" | "tupletIndex" | "contentPath">,
): string {
  const path =
    "contentPath" in target && target.contentPath
      ? target.contentPath
      : target.tupletIndex === undefined
        ? [target.eventIndex]
        : [target.tupletIndex, target.eventIndex];
  return `${HIDDEN_REST_ID_PREFIX}t${path.join("_i")}`;
}

export function hiddenRestPlaceholderId(target: HiddenRestTarget): string {
  return `p${target.partIndex}/m${target.measureIndex}/s${target.sequenceIndex}/${hiddenRestPlaceholderSuffix(target)}`;
}

export function setRestHiddenInScore(score: Score, target: HiddenRestTarget, hidden: boolean): Score {
  const content = resolveTargetContent(score, target, HIDDEN_REST_SCOPE);
  if (hidden) {
    if (content?.type !== "event" || !isRest(content)) return score;
    return replaceSelectedContent(score, target, {
      type: "space",
      duration: durationToFraction(content.duration),
    });
  }
  if (content?.type !== "space") return score;
  const duration = fractionToDuration(content.duration);
  if (!duration) return score;
  return replaceSelectedContent(score, target, { type: "event", duration, rest: {} });
}
