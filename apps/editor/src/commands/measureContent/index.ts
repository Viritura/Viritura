import type { Score } from "@viritura/core";
import type { SelectionState } from "../../store/selectionStore";
import { produce } from "../../score/scoreClone";
import { measureSelectionStaffOffsets, partStaffOffset } from "../../clipboard/clipboardTrackMapping";
import { clearStaffAnnotations, collectContentIds } from "./staffContent";
import { collectNoteIds, dropReferencesToNotes } from "../noteReferences";

export type MeasureContentSelection = Extract<SelectionState, { kind: "measure" }>;

/** Clear musical content without removing bars or changing their structural settings. */
export function clearMeasureContent(score: Score, selection: MeasureContentSelection): Score {
  return produce(score, (next) => {
    const startPart = Math.min(selection.startPartIndex, selection.endPartIndex);
    const endPart = Math.min(Math.max(selection.startPartIndex, selection.endPartIndex), next.parts.length - 1);
    const startMeasure = Math.min(selection.startMeasure, selection.endMeasure);
    const endMeasure = Math.max(selection.startMeasure, selection.endMeasure);
    const staffOffsets = measureSelectionStaffOffsets(score, selection);
    const removedNoteIds = new Set<string>();
    for (let p = startPart; p <= endPart; p++) {
      const part = next.parts[p];
      if (!part) continue;
      const selectsStaff = (staff: number): boolean => {
        const offset = partStaffOffset(score, startPart, p, staff);
        return !staffOffsets || (offset >= staffOffsets.start && offset <= staffOffsets.end);
      };
      const allStaves = Array.from({ length: part.staves ?? 1 }, (_, index) => index + 1).every(selectsStaff);
      for (let m = startMeasure; m <= Math.min(endMeasure, part.measures.length - 1); m++) {
        const measure = part.measures[m];
        if (!measure) continue;
        const removedIds = new Set<string>();
        for (const sequence of measure.sequences) {
          if (!selectsStaff(sequence.staff ?? 1)) continue;
          if (!allStaves) collectContentIds(sequence.content, removedIds);
          collectNoteIds(sequence.content, removedNoteIds);
          if (sequence.content.length > 0) sequence.content = [];
          sequence.fullMeasure = sequence.fullMeasure ?? { visualDuration: { base: "whole" } };
          delete sequence.fullMeasure.fermata;
        }
        if (!allStaves) {
          clearStaffAnnotations(measure, selectsStaff, removedIds);
          continue;
        }
        delete measure.dynamics;
        delete measure.expressions;
        delete measure.pedals;
        delete measure.ottavas;
        delete measure.arpeggios;
        delete measure.nonArpeggios;
        delete measure.beams;
        delete measure.measureRepeat;
      }
    }
    dropReferencesToNotes(next, removedNoteIds);
  });
}
