import type { RhythmicPosition } from "./measure";
import type { LayoutContent, LayoutSource, StaffChange, SystemDefinition } from "./layout";
import type { Score } from "./score";

/** Compare MNX positions exactly, including the ordering of grace notes. */
export function compareStaffChangePositions(a: RhythmicPosition, b: RhythmicPosition): number {
  for (const position of [a, b]) {
    const [numerator, denominator] = position.fraction;
    if (
      !Number.isSafeInteger(numerator) ||
      numerator < 0 ||
      !Number.isSafeInteger(denominator) ||
      denominator <= 0 ||
      (position.graceIndex !== undefined && (!Number.isSafeInteger(position.graceIndex) || position.graceIndex < 0))
    ) {
      throw new RangeError(
        "Staff-change positions require a nonnegative safe fraction, positive denominator, and nonnegative graceIndex.",
      );
    }
  }
  const difference = BigInt(a.fraction[0]) * BigInt(b.fraction[1]) - BigInt(b.fraction[0]) * BigInt(a.fraction[1]);
  if (difference !== 0n) return difference < 0n ? -1 : 1;
  if (a.graceIndex === b.graceIndex) return 0;
  if (a.graceIndex === undefined) return -1;
  if (b.graceIndex === undefined) return 1;
  return a.graceIndex > b.graceIndex ? -1 : 1;
}

/** Resolve the authored sources visible at one position in a score view. */
export function layoutSourcesAtPosition(
  score: Score,
  scoreIndex: number,
  measureIndex: number,
  position: RhythmicPosition = { fraction: [0, 1], graceIndex: 0 },
): LayoutSource[][] {
  const definition = score.scores?.[scoreIndex];
  if (!definition) return [];
  const measureIndices = new Map(
    score.global.measures.flatMap((measure, index) => (measure.id === undefined ? [] : [[measure.id, index] as const])),
  );
  let layoutId: string | undefined;
  let activeSystem: SystemDefinition | undefined;
  for (const page of definition.pages ?? []) {
    for (const system of page.systems) {
      const start = measureIndices.get(system.measure);
      if (start === undefined || start > measureIndex) continue;
      layoutId = system.layout ?? page.layout ?? definition.layout;
      activeSystem = system;
    }
  }
  layoutId ??= definition.layout;
  if (!layoutId) return [];
  const layout = score.layouts?.find((candidate) => candidate.id === layoutId);
  if (!layout) {
    if (activeSystem?.staffChanges?.length) throw new Error(`Staff changes reference missing layout "${layoutId}".`);
    return [];
  }

  function compare(location: StaffChange["start"]): number {
    const index = measureIndices.get(location.measure);
    if (index === undefined) throw new Error(`Staff change references missing measure "${location.measure}".`);
    return index - measureIndex || compareStaffChangePositions(location.position, position);
  }
  function visit(content: readonly LayoutContent[]): LayoutSource[][] {
    return content.flatMap((node) => {
      if (node.type === "group") return visit(node.content);
      const change = activeSystem?.staffChanges?.find(
        (candidate) =>
          candidate.staff === node.id &&
          compare(candidate.start) <= 0 &&
          (candidate.end === undefined || compare(candidate.end) > 0),
      );
      return [change?.sources ?? node.sources];
    });
  }
  return visit(layout.content);
}
