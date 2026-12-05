import type { SequenceContent } from "@viritura/core";

export function collectLyricLineIds(content: readonly SequenceContent[], lineIds: Set<string>): boolean {
  let hasLyrics = false;
  for (const item of content) {
    if (item.type === "event") {
      hasLyrics ||= item.lyrics !== undefined;
      for (const lineId of Object.keys(item.lyrics?.lines ?? {})) lineIds.add(lineId);
    } else if (item.type === "tuplet" || item.type === "grace" || item.type === "tremolo") {
      hasLyrics = collectLyricLineIds(item.content, lineIds) || hasLyrics;
    }
  }
  return hasLyrics;
}
