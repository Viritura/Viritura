import { walkSequenceEvents, type NoteEvent, type Score } from "@viritura/core";

export interface LocatedEvent {
  event: NoteEvent;
  partIndex: number;
  measureIndex: number;
  sequenceIndex: number;
  order: number;
}

export function findEventById(score: Score, eventId: string): LocatedEvent | null {
  let sanitizedMatch: LocatedEvent | null = null;
  for (let partIndex = 0; partIndex < score.parts.length; partIndex++) {
    for (let measureIndex = 0; measureIndex < score.parts[partIndex]!.measures.length; measureIndex++) {
      const measure = score.parts[partIndex]!.measures[measureIndex]!;
      for (let sequenceIndex = 0; sequenceIndex < measure.sequences.length; sequenceIndex++) {
        let order = 0;
        for (const { event } of walkSequenceEvents(measure.sequences[sequenceIndex]!.content)) {
          if (event.id === eventId) return { event, partIndex, measureIndex, sequenceIndex, order };
          if (!sanitizedMatch && event.id?.replaceAll("/", "_") === eventId) {
            sanitizedMatch = { event, partIndex, measureIndex, sequenceIndex, order };
          }
          order++;
        }
      }
    }
  }
  return sanitizedMatch;
}
