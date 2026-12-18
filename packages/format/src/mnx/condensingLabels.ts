import type { CondensingLabelOverride } from "@viritura/core";

export function copyCondensingLabelOverrides(labels: readonly CondensingLabelOverride[]): CondensingLabelOverride[] {
  return labels.map(({ slot, text, hidden }) => ({
    slot,
    ...(text !== undefined ? { text } : {}),
    ...(hidden !== undefined ? { hidden } : {}),
  }));
}
