import type { GlobalLyrics, Score } from "@viritura/core";
import type { ClipboardSelection } from "../commands/clipboardCommands";
import { isLyricId } from "../commands/lyricCommands";
import { collectLyricLineIds } from "../lyrics/lineIds";
import type { SelectionState } from "../store/selectionStore";

export function withClipboardLyricMetadata(score: Score, selection: ClipboardSelection): ClipboardSelection {
  const usedLineIds = new Set<string>();
  let hasLyrics = collectLyricLineIds(selection.events, usedLineIds);
  for (const track of selection.tracks ?? []) {
    hasLyrics = collectLyricLineIds(track.content, usedLineIds) || hasLyrics;
  }
  if (!hasLyrics) return selection;

  const source = score.global.lyrics;
  const ordered =
    usedLineIds.size === 0
      ? [...(source?.lineOrder ?? [])]
      : (source?.lineOrder ?? []).filter((lineId) => usedLineIds.delete(lineId));
  ordered.push(...[...usedLineIds].sort((left, right) => left.localeCompare(right, undefined, { numeric: true })));
  if (ordered.length === 0) throw new Error("Cannot copy event lyrics without a global lyric line order.");
  const lineMetadata = Object.fromEntries(
    ordered.flatMap((lineId) => {
      const metadata = source?.lineMetadata?.[lineId];
      return metadata ? [[lineId, structuredClone(metadata)] as const] : [];
    }),
  );
  const lyrics: GlobalLyrics = {
    lineOrder: ordered,
    ...(Object.keys(lineMetadata).length > 0 ? { lineMetadata } : {}),
  };
  return { ...selection, lyrics };
}

export function withoutSelectedLyrics(
  selection: Extract<SelectionState, { kind: "multi" }>,
): Extract<SelectionState, { kind: "multi" }> {
  return {
    ...selection,
    elementIds: selection.elementIds.filter((elementId) => !isLyricId(elementId)),
  };
}
