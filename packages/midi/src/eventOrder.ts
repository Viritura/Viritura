import type { MidiEvent } from "./types";

const EVENT_TYPE_ORDER: Record<string, number> = { noteOff: 0, programChange: 1, controlChange: 1, noteOn: 2 };

/** Time, then noteOff before controllers before noteOn, instrument changes first. */
export function compareEvents(a: MidiEvent, b: MidiEvent): number {
  if (Math.abs(a.time - b.time) > 1e-9) return a.time - b.time;
  const aOrder = EVENT_TYPE_ORDER[a.type] ?? 1;
  const bOrder = EVENT_TYPE_ORDER[b.type] ?? 1;
  if (aOrder !== bOrder) return aOrder - bOrder;
  if (a.instrumentChange !== b.instrumentChange) return a.instrumentChange ? -1 : 1;
  return a.midiNote - b.midiNote;
}

/** Levels of a pairwise merge tree; level 0 holds the input runs. */
export type MergeTree = readonly (readonly (readonly MidiEvent[])[])[];

/** Stable two-way merge: on ties the left run's event comes first. */
function mergePair(left: readonly MidiEvent[], right: readonly MidiEvent[]): readonly MidiEvent[] {
  if (left.length === 0) return right;
  if (right.length === 0) return left;
  const out = new Array<MidiEvent>(left.length + right.length);
  let i = 0;
  let j = 0;
  let k = 0;
  while (i < left.length && j < right.length) {
    out[k++] = compareEvents(right[j]!, left[i]!) < 0 ? right[j++]! : left[i++]!;
  }
  while (i < left.length) out[k++] = left[i++]!;
  while (j < right.length) out[k++] = right[j++]!;
  return out;
}

/**
 * Merge sorted runs into one list ordered by `compareEvents`, ties resolved by
 * run order. A node of `previous` is reused when both of its children are the
 * same arrays as before, so replacing one run re-merges only its path to the root.
 */
export function mergeOrderedRuns(
  runs: readonly (readonly MidiEvent[])[],
  previous?: MergeTree,
): { events: readonly MidiEvent[]; tree: MergeTree } {
  const tree: (readonly (readonly MidiEvent[])[])[] = [runs];
  let level = runs;
  for (let depth = 0; level.length > 1; depth++) {
    const prevChildren = previous?.[depth];
    const prevParents = previous?.[depth + 1];
    const next: (readonly MidiEvent[])[] = [];
    for (let index = 0; index < level.length; index += 2) {
      const left = level[index]!;
      const right = level[index + 1];
      if (!right) {
        next.push(left);
        continue;
      }
      const reusable =
        prevChildren?.length === level.length &&
        prevChildren[index] === left &&
        prevChildren[index + 1] === right &&
        prevParents?.[index / 2];
      next.push(reusable || mergePair(left, right));
    }
    tree.push(next);
    level = next;
  }
  return { events: level[0] ?? [], tree };
}
