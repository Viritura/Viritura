import {
  getEventNoteheads,
  resolveSequenceEvent,
  walkSequenceEvents,
  type NoteEvent,
  type Score,
  type SequenceContent,
} from "@viritura/core";
import { current, isDraft, original } from "immer";

export function collectNoteIds(content: SequenceContent[], ids: Set<string>): void {
  for (const { event } of walkSequenceEvents(content)) {
    for (const note of getEventNoteheads(event)) {
      if (note.id) ids.add(note.id);
    }
  }
}

export function dropReferencesToNotes(score: Score, removedIds: ReadonlySet<string>): void {
  if (removedIds.size === 0) return;
  const affected = (event: NoteEvent): boolean => hasRemovedReference(event, removedIds);
  for (const [partIndex, part] of score.parts.entries()) {
    // Deletion recipes only remove references, so a part whose pre-edit base
    // has none cannot gain one; skipping it avoids deep-copying an edited part.
    const base = isDraft(part) ? original(part)! : part;
    if (!partHasReference(base, affected)) continue;
    const snapshot = isDraft(part) ? current(part) : part;
    for (const [measureIndex, measure] of snapshot.measures.entries()) {
      for (const [sequenceIndex, sequence] of measure.sequences.entries()) {
        for (const { path } of walkSequenceEvents(sequence.content, undefined, affected)) {
          const content = score.parts[partIndex]!.measures[measureIndex]!.sequences[sequenceIndex]!.content;
          const target = resolveSequenceEvent(content, path);
          if (!target) throw new Error("Note-reference cleanup could not resolve its current event path.");
          pruneEventReferences(target, removedIds);
        }
      }
    }
  }
}

function partHasReference(part: Score["parts"][number], affected: (event: NoteEvent) => boolean): boolean {
  return part.measures.some((measure) =>
    measure.sequences.some((sequence) => !walkSequenceEvents(sequence.content, undefined, affected).next().done),
  );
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
