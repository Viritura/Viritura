import type { Score, NoteEvent } from "@viritura/core";
import {
  getEventNoteheads,
  walkSequenceEvents,
  resolveSequenceEvent,
  setClef,
  removeGlobalMeasures,
} from "@viritura/core";
import { produce } from "../../score/scoreClone";
import { parseClefElementId } from "../../score/clefElementId";
import { collectNoteIds, dropReferencesToNotes } from "../noteReferences";

/** Iterate all NoteEvents, including grace, tuplet, and tremolo endpoints. */
export function* iterAllEvents(score: Score): Generator<NoteEvent> {
  for (const { event } of iterEventLocations(score)) yield event;
}

function* iterEventLocations(score: Score) {
  for (const [partIndex, part] of score.parts.entries()) {
    for (const [measureIndex, measure] of part.measures.entries()) {
      for (const [sequenceIndex, sequence] of measure.sequences.entries()) {
        for (const entry of walkSequenceEvents(sequence.content)) {
          yield { ...entry, partIndex, measureIndex, sequenceIndex };
        }
      }
    }
  }
}

/** Delete a slur reference (selection elementId of form `slur/{src}/{target}`). */
export function deleteSlurByElementId(score: Score, elementId: string): Score | null {
  const slurParts = elementId.split("/");
  const srcEventModelId = slurParts[1];
  const targetEventModelId = slurParts[2];
  if (!srcEventModelId || !targetEventModelId) return null;
  for (const { event: ev, path, partIndex, measureIndex, sequenceIndex } of iterEventLocations(score)) {
    if (ev.id !== srcEventModelId || !ev.slurs) continue;
    const idx = ev.slurs.findIndex((s) => s.target === targetEventModelId);
    if (idx === -1) continue;
    return produce(score, (draft) => {
      const content = draft.parts[partIndex]!.measures[measureIndex]!.sequences[sequenceIndex]!.content;
      const event = resolveSequenceEvent(content, path)!;
      event.slurs!.splice(idx, 1);
      if (event.slurs!.length === 0) delete event.slurs;
    });
  }
  return null;
}

/** Delete a tie reference (selection elementId of form `tie/{srcNote}/{targetNote|lv}`). */
export function deleteTieByElementId(score: Score, elementId: string): Score | null {
  const tieParts = elementId.split("/");
  const srcNoteModelId = tieParts[1];
  const targetNoteModelId = tieParts[2];
  if (!srcNoteModelId || !targetNoteModelId) return null;
  const isLv = targetNoteModelId === "lv";
  for (const sanitized of [false, true]) {
    for (const { event: ev, path, partIndex, measureIndex, sequenceIndex } of iterEventLocations(score)) {
      for (const [noteIndex, note] of getEventNoteheads(ev).entries()) {
        const noteId = sanitized ? note.id?.replaceAll("/", "_") : note.id;
        if (noteId !== srcNoteModelId || !note.ties) continue;
        let idx = note.ties.findIndex((t) => (isLv ? t.lv === true : t.target === targetNoteModelId));
        if (idx === -1 && !isLv) {
          idx = note.ties.findIndex((t) => t.target?.replaceAll("/", "_") === targetNoteModelId);
        }
        if (idx === -1) continue;
        return produce(score, (draft) => {
          const content = draft.parts[partIndex]!.measures[measureIndex]!.sequences[sequenceIndex]!.content;
          const event = resolveSequenceEvent(content, path)!;
          const target = getEventNoteheads(event)[noteIndex]!;
          target.ties!.splice(idx, 1);
          if (target.ties!.length === 0) delete target.ties;
        });
      }
    }
  }
  return null;
}

/**
 * Delete a clef (selection elementId of form `p{part}/m{measure}/clef` or `.../clefN`).
 *
 * Only a clef *change* can be deleted — removing the entry reverts the staff to
 * the clef inherited from earlier measures. The part's establishing clef (the
 * first clef in the part) can't be deleted, since a staff must always have a
 * clef; selecting it and pressing Delete is a no-op. A selected system-start
 * "running" clef on a measure that has no clef of its own is likewise a no-op.
 */
function affectsSameStaff(selectedStaff: number | undefined, candidateStaff: number | undefined): boolean {
  if (selectedStaff === undefined || candidateStaff === undefined) return true;
  return selectedStaff === candidateStaff;
}

function hasEarlierClefForStaff(
  score: Score,
  partIndex: number,
  measureIndex: number,
  clefIndex: number,
  staff: number | undefined,
): boolean {
  const clefs = score.parts[partIndex]!.measures[measureIndex]!.clefs ?? [];
  for (let index = clefIndex - 1; index >= 0; index--) {
    if (affectsSameStaff(staff, clefs[index]!.staff)) return true;
  }

  for (let previousMeasureIndex = measureIndex - 1; previousMeasureIndex >= 0; previousMeasureIndex--) {
    const previousClefs = score.parts[partIndex]!.measures[previousMeasureIndex]!.clefs ?? [];
    for (let index = previousClefs.length - 1; index >= 0; index--) {
      if (affectsSameStaff(staff, previousClefs[index]!.staff)) return true;
    }
  }

  return false;
}

export function deleteClefByElementId(score: Score, elementId: string): Score | null {
  const location = parseClefElementId(elementId);
  if (!location) return null;
  const { partIndex, measureIndex, clefIndex } = location;
  const part = score.parts[partIndex];
  if (!part) return null;
  const measure = part.measures[measureIndex];
  const clefs = measure?.clefs;
  // No clef of its own here (inherited/system-start running clef) → nothing to delete.
  if (!clefs || clefs.length === 0) return null;
  const selectedClef = clefs[clefIndex];
  if (!selectedClef) return null;
  // The first clef affecting a staff must stay — a staff always needs a clef.
  if (!hasEarlierClefForStaff(score, partIndex, measureIndex, clefIndex, selectedClef.staff)) return null;
  if (clefs.length === 1) return setClef(score, measureIndex, partIndex, null);

  return produce(score, (draft) => {
    const nextMeasure = draft.parts[partIndex]!.measures[measureIndex]!;
    nextMeasure.clefs!.splice(clefIndex, 1);
    if (nextMeasure.clefs!.length === 0) delete nextMeasure.clefs;
  });
}

/** Remove bars across all parts; optionally keep one empty bar when removing everything. */
export function removeMeasureRangeFromScore(
  score: Score,
  startM: number,
  endM: number,
  keepEmptyBar = false,
): Score | null {
  const totalMeasures = score.global.measures.length;
  const count = endM - startM + 1;
  if (!Number.isInteger(startM) || !Number.isInteger(endM) || startM < 0 || endM >= totalMeasures || count <= 0)
    return null;
  if (count === totalMeasures) {
    if (!keepEmptyBar) return null;
    const first = score.global.measures[0]!;
    return {
      ...score,
      global: {
        ...score.global,
        measures: [
          {
            ...(first.id && { id: first.id }),
            ...(first.time && { time: first.time }),
            ...(first.key && { key: first.key }),
            ...(first.tempos && { tempos: first.tempos }),
          },
        ],
      },
      parts: score.parts.map((part) => ({
        ...part,
        measures: [
          {
            ...(part.measures[0]?.clefs && { clefs: part.measures[0].clefs }),
            ...(part.measures[0]?.staffConfigs && { staffConfigs: part.measures[0].staffConfigs }),
            sequences: [{ content: [], fullMeasure: { visualDuration: { base: "whole" } } }],
          },
        ],
      })),
      ...(score.scores && {
        scores: score.scores.map((definition) => {
          const { pages, layoutBreaks: _breaks, multimeasureRests: _rests, ...settings } = definition;
          const initialLayout = pages?.flatMap((page) => page.systems)[0]?.layout;
          return { ...settings, ...(initialLayout && { layout: initialLayout }) };
        }),
      }),
    };
  }
  const removedIds = new Set<string>();
  for (const part of score.parts) {
    for (const measure of part.measures.slice(startM, endM + 1)) {
      for (const sequence of measure.sequences) collectNoteIds(sequence.content, removedIds);
    }
  }
  const next = {
    ...score,
    global: {
      ...score.global,
      measures: removeGlobalMeasures(score.global.measures, startM, count),
    },
    parts: score.parts.map((part) => ({
      ...part,
      measures: [...part.measures.slice(0, startM), ...part.measures.slice(endM + 1)],
    })),
  };
  if (removedIds.size === 0) return next;
  return produce(next, (draft) => {
    dropReferencesToNotes(draft, removedIds);
  });
}
