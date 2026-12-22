import type { Score, SequenceContent } from "@viritura/core";
import { eventId, eventSuffix, noteheadId, resolveEventLocation } from "../score/ElementPath";
import type { FixProposal } from "./proposals";
import type { Finding, Severity, SourceLocation } from "./report";

export interface IssueAnchor {
  measureIndex: number;
  partIndex?: number;
  staff?: number;
  elementId?: string;
}

export interface IssueMarker {
  anchor: IssueAnchor;
  severity: Severity;
  /** The finding this marker shows; identifies its row in the Issues panel. */
  finding: Finding;
  /** Scorelint proposed a fix for this finding. */
  fixable?: boolean;
}

export interface ScoreIssue {
  finding: Finding;
  anchor: IssueAnchor | null;
  /** Scorelint's proposed fix for this finding, bound to the analyzed snapshot. */
  proposal?: FixProposal;
}

/**
 * A finding chosen outside the panel (a score marker). Each choice is a new
 * object, so choosing the same finding again still brings its row into view.
 */
export interface FocusedIssue {
  finding: Finding;
  /** Why the score could not show the finding, when it could not. */
  navigation?: string;
}

function wireValue(value: unknown, path: readonly string[]): unknown {
  for (const token of path) {
    if (typeof value !== "object" || value === null || !Object.hasOwn(value, token)) return undefined;
    value = Object.getOwnPropertyDescriptor(value, token)?.value;
  }
  return value;
}

function index(token: string | undefined): number {
  if (!token || !/^(?:0|[1-9]\d*)$/.test(token)) return -1;
  const parsed = Number(token);
  return Number.isSafeInteger(parsed) ? parsed : -1;
}

function eventContent(items: readonly SequenceContent[], path: readonly number[]): SequenceContent | undefined {
  let item: SequenceContent | undefined;
  for (const [depth, i] of path.entries()) {
    item = items[i];
    if (item?.type === "tuplet" || item?.type === "tremolo") items = item.content;
    else if (depth !== path.length - 1) return undefined;
  }
  return item;
}

function eventPath(tokens: readonly string[]) {
  if (tokens[4] !== "sequences" || tokens[6] !== "content") return null;
  const path = [index(tokens[7])];
  let end = 8;
  while (tokens[end] === "content") {
    path.push(index(tokens[end + 1]));
    end += 2;
  }
  const note = tokens[end] === "notes" ? index(tokens[end + 1]) : undefined;
  const targetEnd = end + (note === undefined ? 0 : 2);
  const tie = note !== undefined && tokens[targetEnd] === "ties" && index(tokens[targetEnd + 1]) !== -1;
  if (note === -1 || path.length > 2 || targetEnd + (tie ? 2 : 0) !== tokens.length) return null;
  return { seq: index(tokens[5]), path, note, targetEnd };
}

function eventTarget(
  score: Score,
  wire: unknown,
  tokens: readonly string[],
  anchor: IssueAnchor & { partIndex: number },
  reportedId: string | undefined,
): string | undefined {
  const target = eventPath(tokens);
  if (!target) return undefined;
  const { seq, path, note, targetEnd } = target;
  const sequence = score.parts[anchor.partIndex]?.measures[anchor.measureIndex]?.sequences[seq];
  if (!sequence) return undefined;
  const item = eventContent(sequence.content, path);
  if (item?.type !== "event") return undefined;
  const modelNote = note === undefined ? undefined : item.notes?.[note];
  if (note !== undefined && !modelNote) return undefined;
  if (
    reportedId !== undefined &&
    (wireValue(wire, [...tokens.slice(0, targetEnd), "id"]) !== reportedId ||
      (note === undefined ? item.id : modelNote?.id) !== reportedId)
  )
    return undefined;

  const eventIndex = path[0]!;
  const preceding = sequence.content.slice(0, eventIndex);
  if (!item.id && (path.length > 1 || preceding.some((content) => content.type !== "event"))) return undefined;
  const suffix = eventSuffix(item.id, eventIndex, anchor.measureIndex, seq);
  const id = eventId(anchor.partIndex, anchor.measureIndex, seq, suffix);
  const resolved = resolveEventLocation(id, score);
  if (
    !resolved ||
    resolved.eventIndex !== path.at(-1) ||
    resolved.tupletIndex !== (path.length === 2 ? eventIndex : undefined)
  )
    return undefined;
  return note === undefined ? id : noteheadId(id, note);
}

export function resolveIssueAnchor(score: Score, wire: unknown, location: SourceLocation): IssueAnchor | null {
  if (!location.selector.startsWith("/")) return null;
  const tokens = location.selector
    .slice(1)
    .split("/")
    .map((token) => token.replace(/~1/g, "/").replace(/~0/g, "~"));
  const isGlobal = tokens[0] === "global" && tokens[1] === "measures";
  const isPart = tokens[0] === "parts" && tokens[2] === "measures";
  if (!isGlobal && !isPart) return null;
  const measureIndex = index(tokens[isGlobal ? 2 : 3]);
  if (
    !score.global.measures[measureIndex] ||
    wireValue(wire, tokens) === undefined ||
    (location.measureIndex !== undefined && location.measureIndex !== measureIndex)
  )
    return null;
  if (isGlobal) return location.partId === undefined ? { measureIndex } : null;
  const partIndex = index(tokens[1]);
  const part = score.parts[partIndex];
  if (
    !part?.measures[measureIndex] ||
    (location.partId !== undefined && location.partId !== (part.id ?? `#${partIndex}`))
  )
    return null;
  const anchor = { measureIndex, partIndex, staff: location.staff };
  const elementId = eventTarget(score, wire, tokens, anchor, location.elementId);
  // An unrecognized note or event path must not quietly select a different item.
  if (!elementId && tokens[4] === "sequences" && tokens[6] === "content") return null;
  return { ...anchor, elementId };
}
