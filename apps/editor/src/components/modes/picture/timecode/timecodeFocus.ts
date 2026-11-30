import type { RefObject } from "react";

export function restoreFocus(ref: RefObject<HTMLButtonElement | null>): void {
  // Animation frames may be suspended while the editor is in a background tab.
  setTimeout(() => ref.current?.focus(), 0);
}
