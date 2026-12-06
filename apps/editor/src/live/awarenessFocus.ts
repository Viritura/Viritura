import type { AwarenessFocus } from "@viritura/crdt";
import type { LocalViewportMeasures } from "./liveSessionStore";

interface FocusInputs {
  readonly noteInputActive: boolean;
  readonly cursorMeasureIndex: number | undefined;
  readonly cursorPartIndex: number | undefined;
  readonly cursorStaffIndex: number | undefined;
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
  cursorPartIndex,
  cursorStaffIndex,
  viewport,
}: FocusInputs): AwarenessFocus | undefined {
  const cursorFocus: AwarenessFocus | undefined =
    noteInputActive && cursorMeasureIndex !== undefined
      ? { measureIndex: cursorMeasureIndex, source: "cursor" }
      : undefined;
  if (!viewport) return cursorFocus;
  const cursorStaffs = viewport.visibleCursorStaffs.filter(
    (staff) => staff.measureIndex === cursorMeasureIndex && staff.partIndex === (cursorPartIndex ?? 0),
  );
  const cursorStaffCount = cursorStaffs[0]?.staffCount ?? 0;
  const targetStaffIndex = Math.min(cursorStaffIndex ?? 0, cursorStaffCount - 1);
  const cursorStaffVisible = cursorStaffs.some((staff) => staff.staffIndex === targetStaffIndex);
  if (cursorFocus && cursorStaffVisible) return cursorFocus;
  return { measureIndex: viewport.measureIndex, source: "viewport" };
}
