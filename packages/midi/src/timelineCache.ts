import type { FermataEventSpan, GlobalMeasure, Part, Score } from "@viritura/core";
import { collectPartEventSpans, expandMeasureRepeats } from "@viritura/core";
import type { MeasureSpans } from "./holds";
import type { SectionActivityMemo } from "./sectionDynamics";
import type { MidiEvent, MidiTimeline, TimelineDiagnostic } from "./types";

/**
 * Per-part timeline contributions retained between generations of one score.
 *
 * Correctness relies on the editor's immutable updates: an edited part (and
 * every edited measure inside it) is a new object, while unchanged parts keep
 * their identity. Callers that mutate a score in place must not share a cache
 * across those mutations.
 */
export interface TimelineCache {
  /** @internal */ readonly expanded: WeakMap<Part, { measures: readonly GlobalMeasure[]; part: Part }>;
  /** @internal */ readonly spans: WeakMap<Part, PartSpans>;
  /** @internal */ readonly activity: SectionActivityMemo;
  /** @internal */ readonly parts: WeakMap<Part, PartEntry>;
  /** @internal */ generation: number;
  /** @internal */ context?: { global: Score["global"]; key: string };
  /** @internal */ last?: LastTimeline;
}

interface PartSpans {
  readonly measures: readonly GlobalMeasure[];
  readonly partIndex: number;
  readonly rows: readonly (readonly FermataEventSpan[])[];
  readonly caesuraMeasures: ReadonlySet<number>;
}

/** One part's events before score-wide passes stamp lanes, channels and instruments. */
export interface PartContribution {
  /** Pristine copies, sorted; replay clones them because later passes mutate events. */
  readonly events: readonly MidiEvent[];
  /** Expanded measure index to indices in `events` of noteOffs held across a jump. */
  readonly continuations: ReadonlyMap<number, readonly number[]>;
  readonly diagnostics: readonly TimelineDiagnostic[];
}

interface PartEntry {
  readonly generation: number;
  readonly key: string;
  readonly contribution: PartContribution;
}

interface LastTimeline {
  readonly generation: number;
  readonly key: string;
  readonly parts: readonly Part[];
  readonly timeline: MidiTimeline;
  readonly diagnostics: readonly TimelineDiagnostic[];
  /** The unexpanded score inputs and option key that produced `timeline`. */
  readonly input: TimelineInput;
}

/** Everything `generateTimeline` reads from a score and its options. */
export interface TimelineInput {
  readonly global: Score["global"];
  readonly layouts: Score["layouts"];
  readonly parts: readonly Part[];
  readonly options: string;
}

/** Same inputs as the previous build, checked before any score-wide analysis. */
export function unchangedTimeline(cache: TimelineCache, input: TimelineInput): LastTimeline | undefined {
  const last = cache.last?.input;
  if (
    !last ||
    last.global !== input.global ||
    last.layouts !== input.layouts ||
    last.options !== input.options ||
    last.parts.length !== input.parts.length
  ) {
    return undefined;
  }
  return last.parts.every((part, index) => part === input.parts[index]) ? cache.last : undefined;
}

export function createTimelineCache(): TimelineCache {
  return {
    expanded: new WeakMap(),
    spans: new WeakMap(),
    activity: new WeakMap(),
    parts: new WeakMap(),
    generation: 0,
  };
}

/** Measure-repeat expansion, reusing each part's expansion while it and the bar list are unchanged. */
export function expandRepeatsCached(cache: TimelineCache, score: Score): Score {
  const measures = score.global.measures;
  let measureIds: (string | undefined)[] | undefined;
  let changed = false;
  const parts = score.parts.map((part) => {
    let entry = cache.expanded.get(part);
    if (entry?.measures !== measures) {
      measureIds ??= measures.map((measure) => measure.id);
      entry = { measures, part: expandMeasureRepeats(part, measureIds) };
      cache.expanded.set(part, entry);
    }
    if (entry.part !== part) changed = true;
    return entry.part;
  });
  return changed ? { ...score, parts } : score;
}

/** Hold-schedule span lookup assembled from per-part projections. Rows are
 *  only concatenated where a global fermata or a caesura can use them. */
export function measureSpansCached(cache: TimelineCache, score: Score): MeasureSpans {
  const measures = score.global.measures;
  const sources = score.parts.map((part, partIndex) => {
    const cached = cache.spans.get(part);
    if (cached?.measures === measures && cached.partIndex === partIndex) return cached;
    const rows = collectPartEventSpans(part, partIndex, measures);
    const caesuraMeasures = new Set<number>();
    rows.forEach((row, measureIndex) => {
      if (row.some((span) => span.event?.markings?.caesura ?? span.sequence.fullMeasure?.caesura)) {
        caesuraMeasures.add(measureIndex);
      }
    });
    const source: PartSpans = { measures, partIndex, rows, caesuraMeasures };
    cache.spans.set(part, source);
    return source;
  });
  return (measureIndex) => {
    const needed =
      (measures[measureIndex]?.fermatas?.length ?? 0) > 0 ||
      sources.some((source) => source.caesuraMeasures.has(measureIndex));
    return needed ? sources.flatMap((source) => source.rows[measureIndex] ?? []) : [];
  };
}

/** Advance the generation when any score-wide timing input changes; every part entry then misses. */
export function enterContext(cache: TimelineCache, global: Score["global"], key: string): number {
  if (cache.context?.global !== global || cache.context.key !== key) {
    cache.generation++;
    cache.context = { global, key };
  }
  return cache.generation;
}

export function cachedPart(
  cache: TimelineCache,
  part: Part,
  generation: number,
  key: string,
): PartContribution | undefined {
  const entry = cache.parts.get(part);
  return entry?.generation === generation && entry.key === key ? entry.contribution : undefined;
}

/** Sort a freshly generated part and retain pristine copies for later replay. */
export function storePart(
  cache: TimelineCache,
  part: Part,
  generation: number,
  key: string,
  events: MidiEvent[],
  continuations: ReadonlyMap<number, readonly MidiEvent[]>,
  diagnostics: readonly TimelineDiagnostic[],
): void {
  const continuationIndices = new Map<number, number[]>();
  if (continuations.size > 0) {
    const indexOf = new Map(events.map((event, index) => [event, index]));
    for (const [expandedIndex, continued] of continuations) {
      // A held noteOff is always flushed into its part's events before the part ends.
      continuationIndices.set(
        expandedIndex,
        continued.map((event) => indexOf.get(event)!),
      );
    }
  }
  const contribution: PartContribution = {
    events: events.map((event) => ({ ...event })),
    continuations: continuationIndices,
    diagnostics,
  };
  cache.parts.set(part, { generation, key, contribution });
}

/** Append fresh copies of a cached part, keeping continuation aliases on the copies. */
export function replayPart(
  contribution: PartContribution,
  out: MidiEvent[],
  continuations: Map<number, MidiEvent[]>,
): void {
  const copies = contribution.events.map((event) => ({ ...event }));
  for (const copy of copies) out.push(copy);
  for (const [expandedIndex, indices] of contribution.continuations) {
    const list = continuations.get(expandedIndex) ?? [];
    for (const index of indices) list.push(copies[index]!);
    continuations.set(expandedIndex, list);
  }
}

/** The previous result is reused only when its score-wide key, generation, and every part identity match. */
export function cachedTimeline(
  cache: TimelineCache,
  generation: number,
  key: string,
  parts: readonly Part[],
): LastTimeline | undefined {
  const last = cache.last;
  if (!last || last.generation !== generation || last.key !== key || last.parts.length !== parts.length) {
    return undefined;
  }
  return last.parts.every((part, index) => part === parts[index]) ? last : undefined;
}

export function storeTimeline(
  cache: TimelineCache,
  generation: number,
  key: string,
  parts: readonly Part[],
  timeline: MidiTimeline,
  diagnostics: readonly TimelineDiagnostic[],
  input: TimelineInput,
): void {
  cache.last = { generation, key, parts, timeline, diagnostics, input };
}
