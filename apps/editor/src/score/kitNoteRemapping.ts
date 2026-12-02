import { walkSequenceEvents, type Part } from "@viritura/core";

export function remapKitNoteRefs(part: Part, remap: ReadonlyMap<string, string>): void {
  if (remap.size === 0) return;
  for (const measure of part.measures) {
    for (const sequence of measure.sequences ?? []) {
      for (const { event } of walkSequenceEvents(sequence.content)) {
        for (const note of event.kitNotes ?? []) {
          const next = remap.get(note.kitComponent);
          if (next !== undefined) note.kitComponent = next;
        }
      }
    }
  }
}
