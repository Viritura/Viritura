import type { FermataEventSpan, GlobalMeasure, Part, Score } from "@viritura/core";
import { collectPartEventSpans, expandMeasureRepeats } from "@viritura/core";
import type { MeasureSpans } from "./holds";
import type { SectionActivityMemo } from "./sectionDynamics";
import type { MergeTree } from "./eventOrder";
import type { PartPlayback } from "./partPlayback";
import type { MidiEvent, MidiTimeline, TimelineDiagnostic } from "./types";

/**
 * Per-part performed events, and the merge of them, retained between
 * generations of one score.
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
  /** @internal */ merge?: MergeTree;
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

/** One part's performed events and what its build reported. */
export interface PartOutput extends PartPlayback {
  readonly rhythmDiagnostics: readonly TimelineDiagnostic[];
}

export interface PartEntry {
  readonly generation: number;
  readonly key: string;
  readonly output: PartOutput;
  /** The events on their physical channels, for the lane-to-channel map in `key`. */
  stamped?: { readonly key: string; readonly events: readonly MidiEvent[] };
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

/** A part's output for this generation and key, built on a miss. */
export function partEntry(
  cache: TimelineCache,
  part: Part,
  generation: number,
  key: string,
  build: () => PartOutput,
): PartEntry {
  const entry = cache.parts.get(part);
  if (entry?.generation === generation && entry.key === key) return entry;
  const fresh: PartEntry = { generation, key, output: build() };
  cache.parts.set(part, fresh);
  return fresh;
}

/** A part's events on their physical channels, reused while its channel map is unchanged. */
export function stampedEvents(
  entry: PartEntry,
  channelKey: string,
  stamp: (events: readonly MidiEvent[]) => readonly MidiEvent[],
): readonly MidiEvent[] {
  if (entry.stamped?.key !== channelKey) entry.stamped = { key: channelKey, events: stamp(entry.output.events) };
  return entry.stamped.events;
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
