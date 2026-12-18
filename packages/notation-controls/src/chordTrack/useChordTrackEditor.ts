import { useState } from "react";
import type { Score } from "@viritura/core";
import { pointChord } from "./trackGeometry";
import type { TimedChord, TrackPoint } from "./types";

export interface TrackEditorTarget {
  point: TrackPoint;
  position: { x: number; y: number };
}

/** Score changes behind the chord track; the host owns the document, selection and audition. */
export interface ChordTrackActions {
  /** Select the chord at a point (clearing the selection when there is none). Return false when unavailable. */
  select(point: TrackPoint, options: { audition: boolean }): boolean;
  /** Enter chord text at a point. Return false to keep the entry open. */
  commit(point: TrackPoint, text: string): boolean;
  move(source: TimedChord, target: TrackPoint): void;
  /** Return false when the chord could not be removed. */
  remove(point: TrackPoint): boolean;
}

/** Chord entry state for one track: which point is being edited and where its popover sits. */
export function useChordTrackEditor(
  globalMeasures: Score["global"]["measures"] | undefined,
  chords: readonly TimedChord[],
  actions: ChordTrackActions,
) {
  const [editor, setEditor] = useState<TrackEditorTarget | null>(null);

  function open(point: TrackPoint, rect: DOMRect) {
    if (!actions.select(point, { audition: false })) return;
    setEditor({ point, position: { x: rect.x + rect.width / 2, y: rect.bottom + 8 } });
  }

  function select(point: TrackPoint) {
    actions.select(point, { audition: true });
  }

  function commit(text: string): boolean {
    if (!editor) return false;
    if (!text.trim()) return true;
    return actions.commit(editor.point, text);
  }

  function remove(point: TrackPoint) {
    if (actions.remove(point)) setEditor(null);
  }

  const selected = editor ? pointChord(chords, editor.point) : undefined;
  const initialText = selected?.symbol.rawText ?? "";
  return {
    globalMeasures,
    chords,
    editor,
    setEditor,
    open,
    select,
    move: actions.move,
    commit,
    remove,
    selected,
    initialText,
  };
}

export type ChordTrackEditing = ReturnType<typeof useChordTrackEditor>;
