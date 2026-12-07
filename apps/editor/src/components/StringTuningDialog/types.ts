import type { Pitch } from "@viritura/core";

export interface StringTuningTarget {
  partName: string;
  /** Catalog instrument id, used to suggest a starting preset. */
  instrumentId?: string;
  /** Current opening tuning (string 1 first), or null when the part has none. */
  strings: readonly Pitch[] | null;
}
