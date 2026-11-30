import type { NoteEvent, Score, Sequence, SequenceContent } from "@viritura/core";

/** Address of one item of sequence content, as carried by selections and edit commands. */
export interface ContentTarget {
  partIndex: number;
  measureIndex: number;
  sequenceIndex: number;
  /** Index within the addressed content array (sequence, tuplet, tremolo or grace group). */
  eventIndex: number;
  /** Index of the enclosing tuplet (or, where accepted, tremolo) in the sequence content. */
  tupletIndex?: number;
  /** Index of the enclosing grace group in the sequence content. */
  graceContainerIndex?: number;
  /** Full content index path through recursively nested tuplets. */
  contentPath?: readonly number[];
}

/**
 * Container addresses a lookup honours. Edits differ in where they apply, so
 * callers opt in explicitly: unlisted addresses are ignored, and a tuplet
 * index that names a tremolo container fails unless `tremolo` is set.
 */
export interface ContentScope {
  tremolo?: boolean;
  grace?: boolean;
  nested?: boolean;
}

/** A content array and the index of the addressed item within it. */
export interface ContentSlot {
  content: SequenceContent[];
  index: number;
}

type SequenceLocalTarget = Pick<ContentTarget, "eventIndex" | "tupletIndex" | "graceContainerIndex" | "contentPath">;

/** Resolve the content array holding the addressed item, or null when a container address is invalid. */
export function targetContentSlot(
  sequence: Sequence,
  target: SequenceLocalTarget,
  scope: ContentScope = {},
): ContentSlot | null {
  const path = scope.nested ? target.contentPath : undefined;
  if (path) {
    if (path.length === 0) return null;
    let content = sequence.content;
    for (let depth = 0; depth < path.length - 1; depth++) {
      const container = content[path[depth]!];
      if (container?.type !== "tuplet") return null;
      content = container.content;
    }
    return { content, index: path[path.length - 1]! };
  }
  if (scope.grace && target.graceContainerIndex !== undefined) {
    const grace = sequence.content[target.graceContainerIndex];
    return grace?.type === "grace" ? { content: grace.content, index: target.eventIndex } : null;
  }
  if (target.tupletIndex !== undefined) {
    const container = sequence.content[target.tupletIndex];
    if (container?.type === "tuplet" || (scope.tremolo && container?.type === "tremolo")) {
      return { content: container.content, index: target.eventIndex };
    }
    return null;
  }
  return { content: sequence.content, index: target.eventIndex };
}

/** Resolve the addressed sequence content item. */
export function resolveTargetContent(
  score: Score,
  target: ContentTarget,
  scope: ContentScope = {},
): SequenceContent | undefined {
  const sequence = score.parts[target.partIndex]?.measures[target.measureIndex]?.sequences[target.sequenceIndex];
  if (!sequence) return undefined;
  const slot = targetContentSlot(sequence, target, scope);
  return slot?.content[slot.index];
}

/** Resolve the addressed item when it is a note, chord or rest event. */
export function resolveTargetEvent(score: Score, target: ContentTarget, scope: ContentScope = {}): NoteEvent | null {
  const content = resolveTargetContent(score, target, scope);
  return content?.type === "event" ? content : null;
}
