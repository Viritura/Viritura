import { useMemo } from "react";
import type {
  Score,
  NoteEvent,
  Note,
  KitNote,
  Tie,
  Slur,
  Glissando,
  Sequence,
  SequenceContent,
  Fermata,
} from "@viritura/core";
import { getEventNoteheads } from "@viritura/core";
import type { SelectionState } from "../../store/selectionStore";
import type { NotationSelectionTarget } from "../../commands/notationInspectorCommands";
import { extractNoteIndex } from "../../score/ElementPath";
import { resolveTargetContent } from "../../score/contentTarget";

export interface NotationInspectorSelection {
  selectedEvent: SequenceContent | null;
  noteIndex: number;
  selectedNotehead: Note | KitNote | null;
  selectedNote: Note | null;
  selectedTie: Tie | null;
  selectedSlur: Slur | null;
  selectedGlissando: Glissando | null;
  selectedTrill: NonNullable<NoteEvent["markings"]>["trill"] | null;
  selectedFermata: Fermata | null;
  selectedSequence: Sequence | null;
  selectedContent: SequenceContent | null;
  isTuplet: boolean;
  isEvent: boolean;
}

function resolveSelectedEvent(score: Score, target: NotationSelectionTarget): SequenceContent | null {
  const { sequenceIndex, eventIndex } = target;
  if (sequenceIndex === undefined || eventIndex === undefined) return null;
  return (
    resolveTargetContent(
      score,
      { ...target, sequenceIndex, eventIndex },
      { tremolo: true, grace: true, nested: true },
    ) ?? null
  );
}

function resolveNoteIndex(selection: SelectionState, target: NotationSelectionTarget | null): number {
  if (target?.noteIndex !== undefined) return target.noteIndex;
  if (selection.kind === "single") {
    const ni = extractNoteIndex(selection.elementId);
    if (ni !== undefined) return ni;
  }
  return 0;
}

function resolveSelectedSequence(score: Score | null, target: NotationSelectionTarget | null): Sequence | null {
  if (!score || !target || target.sequenceIndex === undefined) return null;
  return score.parts[target.partIndex]?.measures[target.measureIndex]?.sequences[target.sequenceIndex] ?? null;
}

function resolveSelectedContent(
  sequence: Sequence | null,
  target: NotationSelectionTarget | null,
): SequenceContent | null {
  if (!sequence || target?.eventIndex === undefined) return null;
  return sequence.content[target.eventIndex] ?? null;
}

function resolveSelectedFermata(event: NoteEvent | null): Fermata | null {
  return event?.fermata ?? null;
}

function resolveSelectedGlissando(event: NoteEvent | null, target: NotationSelectionTarget | null): Glissando | null {
  return event?.glissandos?.[target?.glissandoIndex ?? 0] ?? null;
}

function resolveSelectedTie(event: NoteEvent | null, noteIndex: number, tieIndex: number): Tie | null {
  if (!event) return null;
  const note = getEventNoteheads(event)[noteIndex] ?? event.notes?.[0];
  return note?.ties?.[tieIndex] ?? null;
}

function buildSelection(
  selection: SelectionState,
  score: Score | null,
  target: NotationSelectionTarget | null,
): NotationInspectorSelection {
  const selectedEvent = target && score ? resolveSelectedEvent(score, target) : null;
  const noteIndex = resolveNoteIndex(selection, target);
  const eventNode: NoteEvent | null = selectedEvent?.type === "event" ? (selectedEvent as NoteEvent) : null;
  const noteheads = eventNode ? getEventNoteheads(eventNode) : [];
  const selectedNotehead = noteheads[noteIndex] ?? noteheads[0] ?? null;
  const selectedNote: Note | null = selectedNotehead && "pitch" in selectedNotehead ? selectedNotehead : null;
  const selectedTie = resolveSelectedTie(eventNode, noteIndex, target?.tieIndex ?? 0);
  const selectedSlur: Slur | null = eventNode ? (eventNode.slurs?.[target?.slurIndex ?? 0] ?? null) : null;
  const selectedGlissando = resolveSelectedGlissando(eventNode, target);
  const selectedTrill = eventNode ? (eventNode.markings?.trill ?? null) : null;
  const selectedFermata = resolveSelectedFermata(eventNode);
  const selectedSequence = resolveSelectedSequence(score, target);
  const selectedContent = resolveSelectedContent(selectedSequence, target);

  return {
    selectedEvent,
    noteIndex,
    selectedNotehead,
    selectedNote,
    selectedTie,
    selectedSlur,
    selectedGlissando,
    selectedTrill,
    selectedFermata,
    selectedSequence,
    selectedContent,
    isTuplet: selectedContent?.type === "tuplet",
    isEvent: selectedContent?.type === "event",
  };
}

export function useNotationInspectorSelection(
  selection: SelectionState,
  score: Score | null,
  target: NotationSelectionTarget | null,
): NotationInspectorSelection {
  return useMemo(() => buildSelection(selection, score, target), [selection, score, target]);
}
