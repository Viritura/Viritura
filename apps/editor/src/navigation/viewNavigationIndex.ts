import type { LayoutContent, LayoutSource, Score } from "@viritura/core";
import { chordViewSources } from "../score/chordSourceContext";
import type { NavigationIndex } from "./NavigationIndex";

function layoutSources(content: LayoutContent[]): LayoutSource[][] {
  return content.flatMap((node) => (node.type === "group" ? layoutSources(node.content) : [node.sources]));
}

/** Restrict edge navigation to sources rendered in the current score view. */
export function viewNavigationIndex(
  score: Score,
  index: NavigationIndex,
  scoreIndex: number,
  selectedPartIds: readonly string[],
): NavigationIndex {
  const definition = score.scores?.[scoreIndex];
  const selected = new Set(selectedPartIds);
  const layoutId = definition?.layout ?? definition?.pages?.[0]?.systems?.[0]?.layout;
  const filterLayout = score.layouts?.find((layout) => layout.id === layoutId);
  const filteredSources: LayoutSource[][] | null = selected.size
    ? filterLayout
      ? layoutSources(filterLayout.content).filter((staff) => staff.some((source) => selected.has(source.part)))
      : selectedPartIds.map((part) => [{ part }])
    : null;
  const byMeasure = new Map<number, LayoutSource[][]>();

  return {
    entries: index.entries.filter((entry) => {
      if (entry.partIndex < 0) return true;
      const part = score.parts[entry.partIndex];
      if (!part?.id) return !selected.size && !layoutId;
      let sources = filteredSources ?? byMeasure.get(entry.measureIndex);
      if (!sources) {
        sources = chordViewSources(score, scoreIndex, entry.measureIndex, []);
        byMeasure.set(entry.measureIndex, sources);
      }
      if (!sources.length && !filteredSources && !layoutId) return true;
      const staff = part.measures[entry.measureIndex]?.sequences[entry.sequenceIndex]?.staff ?? 1;
      return sources.some((rendered) =>
        rendered.some((source) => source.part === part.id && (source.staff ?? 1) === staff),
      );
    }),
  };
}
