import { SEVERITY_ORDER } from "./issueGroups";
import type { Severity } from "./report";

/** Least severe finding highlighted in the score, or "off" to highlight none. */
export type ScoreHighlight = Severity | "off";

/** Default: errors and warnings are highlighted; info stays in the panel. */
export const DEFAULT_SCORE_HIGHLIGHT: ScoreHighlight = "warning";

export const SCORE_HIGHLIGHT_OPTIONS: readonly { value: ScoreHighlight; label: string }[] = [
  { value: "error", label: "Highlight errors" },
  { value: "warning", label: "Highlight warnings and errors" },
  { value: "info", label: "Highlight all findings" },
  { value: "off", label: "Highlight nothing" },
];

const STORAGE_KEY = "viritura.issues.highlight";

export function highlightsSeverity(highlight: ScoreHighlight, severity: Severity): boolean {
  return highlight !== "off" && SEVERITY_ORDER[severity] <= SEVERITY_ORDER[highlight];
}

export function isScoreHighlight(value: unknown): value is ScoreHighlight {
  return SCORE_HIGHLIGHT_OPTIONS.some((option) => option.value === value);
}

/** An editor preference, not a scorelint.json setting: the config rejects unknown keys. */
export function storedScoreHighlight(): ScoreHighlight {
  try {
    const stored = globalThis.localStorage?.getItem(STORAGE_KEY);
    return isScoreHighlight(stored) ? stored : DEFAULT_SCORE_HIGHLIGHT;
  } catch {
    return DEFAULT_SCORE_HIGHLIGHT;
  }
}

export function storeScoreHighlight(highlight: ScoreHighlight): void {
  try {
    globalThis.localStorage?.setItem(STORAGE_KEY, highlight);
  } catch {
    /* storage unavailable: the choice lasts for this session */
  }
}
