/**
 * useLocalCursorBroadcast — publishes the local user's cursor position,
 * focus measure, and note-input mode to the live session's awareness channel
 * so other peers can render remote cursors and presence locations.
 *
 * Awareness payload structure is owned by <c>@viritura/crdt</c>; this hook
 * is the bridge from the editor's local stores into that schema.
 */

import { useEffect } from "react";
import type { CollaboratorIdentity, VirituraAwarenessState } from "@viritura/crdt";
import { useNoteInput } from "../store/noteInputStore";
import { chooseAwarenessFocus } from "./awarenessFocus";
import { useLiveSessionStore } from "./liveSessionStore";

export function useLocalCursorBroadcast(identity: CollaboratorIdentity | null): void {
  const session = useLiveSessionStore((s) => s.session);
  const viewport = useLiveSessionStore((s) => s.localViewport);
  const { state: noteInput } = useNoteInput();

  useEffect(() => {
    if (!session || !identity) return;
    const next: VirituraAwarenessState = {
      identity,
      mode: noteInput.active ? "note-input" : "normal",
      cursor: noteInput.cursorPosition
        ? {
            measureIndex: noteInput.cursorPosition.measureIndex,
            partIndex: noteInput.cursorPosition.partIndex,
            beatPosition: noteInput.cursorPosition.beatPosition,
            staffIndex: noteInput.cursorPosition.staffIndex,
          }
        : undefined,
      focus: chooseAwarenessFocus({
        noteInputActive: noteInput.active,
        cursorMeasureIndex: noteInput.cursorPosition?.measureIndex,
        cursorPartIndex: noteInput.cursorPosition?.partIndex,
        cursorStaffIndex: noteInput.cursorPosition?.staffIndex,
        viewport,
      }),
    };
    session.setLocalAwareness(next);
  }, [session, identity, noteInput.active, noteInput.cursorPosition, viewport]);
}
