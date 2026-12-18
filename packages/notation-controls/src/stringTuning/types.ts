import type { Pitch } from "@viritura/core";

export interface StringTuningTarget {
  partName: string;
  /** Catalog instrument id, used to suggest a starting preset. */
  instrumentId?: string;
  /** Current opening tuning (string 1 first), or null when the part has none. */
  strings: readonly Pitch[] | null;
}

export interface StringTuningEdit {
  /** Open strings, string 1 (highest) first. Null removes every tuning from the part. */
  strings: readonly Pitch[] | null;
  /** Give notes without tablature a string under the new tuning. */
  assignStrings: boolean;
}
