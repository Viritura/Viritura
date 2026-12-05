import type { NoteEvent, Score } from "@viritura/core";
import type { GraceLocation } from "./ElementPath";

export function getGraceEventAtLocation(score: Score, location: GraceLocation): NoteEvent | undefined {
  const sequence = score.parts[location.partIndex]?.measures[location.measureIndex]?.sequences[location.sequenceIndex];
  const root = location.tupletIndex === undefined ? undefined : sequence?.content[location.tupletIndex];
  const content = root?.type === "tuplet" || root?.type === "tremolo" ? root.content : sequence?.content;
  const container = content?.[location.graceContainerIndex];
  return container?.type === "grace" ? container.content[location.graceNoteIndex] : undefined;
}
