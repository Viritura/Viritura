import type { AwarenessFocus } from "@viritura/crdt";
import type { LocalViewportMeasures } from "./liveSessionStore";

interface FocusInputs {
  readonly noteInputActive: boolean;
  readonly cursorMeasureIndex: number | undefined;
  readonly viewport: LocalViewportMeasures | null;
}

/**
 * Pick the position collaborators see for this user. The note-input cursor
 * wins while note input is active and the cursor's measure is on screen;
 * once the user scrolls away from it, the viewport measure takes over.
 */
export function chooseAwarenessFocus({
  noteInputActive,
  cursorMeasureIndex,
  viewport,
}: FocusInputs): AwarenessFocus | undefined {
  const cursorFocus: AwarenessFocus | undefined =
    noteInputActive && cursorMeasureIndex !== undefined
      ? { measureIndex: cursorMeasureIndex, source: "cursor" }
      : undefined;
  if (!viewport) return cursorFocus;
  if (cursorFocus && viewport.visibleMeasureIndices.includes(cursorFocus.measureIndex)) return cursorFocus;
  return { measureIndex: viewport.measureIndex, source: "viewport" };
}
