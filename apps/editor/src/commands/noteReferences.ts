import {
  getEventNoteheads,
  resolveSequenceEvent,
  walkSequenceEvents,
  type NoteEvent,
  type Score,
  type SequenceContent,
} from "@viritura/core";
import { current, isDraft } from "immer";

export function collectNoteIds(content: SequenceContent[], ids: Set<string>): void {
  for (const { event } of walkSequenceEvents(content)) {
    for (const note of getEventNoteheads(event)) {
      if (note.id) ids.add(note.id);
    }
  }
}

export function dropReferencesToNotes(score: Score, removedIds: ReadonlySet<string>): void {
  if (removedIds.size === 0) return;
  const snapshot = isDraft(score) ? current(score) : score;
  const affected = (event: NoteEvent): boolean => hasRemovedReference(event, removedIds);
  for (const [partIndex, part] of snapshot.parts.entries()) {
    for (const [measureIndex, measure] of part.measures.entries()) {
      for (const [sequenceIndex, sequence] of measure.sequences.entries()) {
        for (const { path } of walkSequenceEvents(sequence.content, undefined, affected)) {
          const content = score.parts[partIndex]!.measures[measureIndex]!.sequences[sequenceIndex]!.content;
          const target = resolveSequenceEvent(content, path);
          if (target) pruneEventReferences(target, removedIds);
        }
      }
    }
  }
}

function hasRemovedReference(event: NoteEvent, removedIds: ReadonlySet<string>): boolean {
  return (
    getEventNoteheads(event).some((note) =>
      note.ties?.some((tie) => tie.target !== undefined && removedIds.has(tie.target)),
    ) ||
    (event.slurs ?? []).some(
      (slur) =>
        (slur.startNote !== undefined && removedIds.has(slur.startNote)) ||
        (slur.endNote !== undefined && removedIds.has(slur.endNote)),
    )
  );
}

function pruneEventReferences(event: NoteEvent, removedIds: ReadonlySet<string>): void {
  for (const note of getEventNoteheads(event)) {
    if (!note.ties) continue;
    const kept = note.ties.filter((tie) => !(tie.target !== undefined && removedIds.has(tie.target)));
    if (kept.length === note.ties.length) continue;
    if (kept.length === 0) delete note.ties;
    else note.ties = kept;
  }

  for (const slur of event.slurs ?? []) {
    if (slur.startNote !== undefined && removedIds.has(slur.startNote)) delete slur.startNote;
    if (slur.endNote !== undefined && removedIds.has(slur.endNote)) delete slur.endNote;
  }
}
