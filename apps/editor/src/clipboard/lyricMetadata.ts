import type { GlobalLyrics, Score } from "@viritura/core";
import type { ClipboardSelection } from "../commands/clipboardCommands";
import { isLyricId } from "../commands/lyricCommands";
import { collectContentLineIds } from "../lyrics";
import type { SelectionState } from "../store/selectionStore";

export function withClipboardLyricMetadata(score: Score, selection: ClipboardSelection): ClipboardSelection {
  const usedLineIds = new Set<string>();
  collectContentLineIds(selection.events, usedLineIds);
  for (const track of selection.tracks ?? []) collectContentLineIds(track.content, usedLineIds);
  if (usedLineIds.size === 0) return selection;

  const source = score.global.lyrics;
  const ordered = (source?.lineOrder ?? []).filter((lineId) => usedLineIds.delete(lineId));
  ordered.push(...[...usedLineIds].sort((left, right) => left.localeCompare(right, undefined, { numeric: true })));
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
