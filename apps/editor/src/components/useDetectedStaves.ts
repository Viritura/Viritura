import { useLayoutEffect, type RefObject } from "react";
import { detectStavesForViewMode, whenPresentedAndIdle, type DisplayList, type StaffInfo } from "@viritura/renderer";

/**
 * Staves of the current display list for cursor painting and click snapping.
 * Bounds-based detection (rather than counting 5 drawn staff lines) is
 * required for any staff configured with a non-standard line count, e.g.
 * single-line unpitched-percussion staves.
 *
 * Detection runs immediately while note input is active. Otherwise staves are
 * warmed after the frame is presented and idle, keeping detection off the
 * publication path; normal-mode pitch previews detect on demand if needed.
 */
export function useDetectedStaves(
  stavesRef: RefObject<StaffInfo[]>,
  displayList: DisplayList | null | undefined,
  viewMode: Parameters<typeof detectStavesForViewMode>[1],
  noteInputActive: boolean,
): void {
  useLayoutEffect(() => {
    if (!displayList) {
      stavesRef.current = [];
      return;
    }
    if (noteInputActive) {
      stavesRef.current = detectStavesForViewMode(displayList, viewMode);
      return;
    }
    stavesRef.current = [];
    return whenPresentedAndIdle(() => {
      stavesRef.current = detectStavesForViewMode(displayList, viewMode);
    });
  }, [stavesRef, displayList, viewMode, noteInputActive]);
}
