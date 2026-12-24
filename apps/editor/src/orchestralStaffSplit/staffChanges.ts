import type { LayoutContent, LayoutSource, Score, ScoreDefinition } from "@viritura/core";

function hasStaffChanges(score: ScoreDefinition): boolean {
  return score.pages?.some((page) => page.systems.some((system) => system.staffChanges?.length)) ?? false;
}

export function requireRetainedStaffChanges(
  scores: readonly ScoreDefinition[],
  retained: readonly (ScoreDefinition | undefined)[],
): void {
  if (scores.some((score) => !retained.includes(score) && hasStaffChanges(score))) {
    throw new Error("Cannot split orchestral parts: a score view being replaced contains authored staff changes.");
  }
}

function containsStaff(content: readonly LayoutContent[], id: string): boolean {
  return content.some((node) => (node.type === "group" ? containsStaff(node.content, id) : node.id === id));
}

export function remapStaffChanges(
  definition: ScoreDefinition,
  result: Score,
  expandSource: (source: LayoutSource) => LayoutSource[],
): ScoreDefinition {
  if (!hasStaffChanges(definition)) return { ...definition };
  const partIds = new Set(result.parts.map((part) => part.id));
  const labelTargets = new Set([
    ...partIds,
    ...(result.performers ?? []).flatMap((performer) => (performer.id ? [performer.id] : [])),
  ]);
  return {
    ...definition,
    pages: definition.pages?.map((page) => ({
      ...page,
      systems: page.systems.map((system) => {
        if (!system.staffChanges?.length) return system;
        const layoutId = system.layout ?? page.layout ?? definition.layout;
        const layout = result.layouts?.find((candidate) => candidate.id === layoutId);
        return {
          ...system,
          staffChanges: system.staffChanges.map((change) => {
            if (!layout || !containsStaff(layout.content, change.staff)) {
              throw new Error(
                `Cannot split orchestral parts: staff-change target "${change.staff}" has no single surviving staff.`,
              );
            }
            const sources = change.sources.flatMap(expandSource);
            if (
              sources.some(
                (source) =>
                  !partIds.has(source.part) ||
                  (source.labelRef?.target !== undefined && !labelTargets.has(source.labelRef.target)),
              )
            ) {
              throw new Error(
                `Cannot split orchestral parts: a replacement source or label for staff "${change.staff}" cannot be mapped.`,
              );
            }
            return { ...change, sources };
          }),
        };
      }),
    })),
  };
}
