import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type { NoteEvent, Part, PartMeasure, Score } from "@viritura/core";
import { parseMnx } from "../../../format/src/index";
import { createTimelineCache, generateTimeline, type TimelineCache, type TimelineOptions } from "../index";
import { compareEvents } from "../eventOrder";

function fixture(name: string): Score {
  return parseMnx(
    JSON.parse(readFileSync(new URL(`../../../../mnx/fixtures/notation/${name}.mnx`, import.meta.url), "utf8")),
  );
}

function soundingEvent(measure: PartMeasure): NoteEvent | undefined {
  for (const sequence of measure.sequences) {
    for (const item of sequence.content) if (item.type === "event" && item.notes?.length) return item;
  }
  return undefined;
}

/** Immutable edit of one measure, as the editor's Immer updates produce. */
function editFirstNote(score: Score, partIndex: number): Score {
  const part = score.parts[partIndex]!;
  const measureIndex = part.measures.findIndex((measure) => soundingEvent(measure));
  expect(measureIndex).toBeGreaterThanOrEqual(0);
  const measure = structuredClone(part.measures[measureIndex]!);
  const note = soundingEvent(measure)!.notes![0]!;
  note.pitch = { ...note.pitch, octave: note.pitch.octave + 1 };
  const measures = part.measures.map((original, index) => (index === measureIndex ? measure : original));
  return {
    ...score,
    parts: score.parts.map((original, index) => (index === partIndex ? { ...part, measures } : original)),
  };
}

function editGlobal(score: Score, edit: (measures: Score["global"]["measures"]) => void): Score {
  const measures = structuredClone(score.global.measures);
  edit(measures);
  return { ...score, global: { ...score.global, measures } };
}

function withParts(score: Score, parts: Part[]): Score {
  return { ...score, parts };
}

/** Distinct explicit lanes per part index, read directly from the events. */
function scannedLaneIds(timeline: ReturnType<typeof generateTimeline>, partCount: number): string[][] {
  return Array.from({ length: partCount }, (_, partIndex) =>
    [
      ...new Set(
        timeline.events.flatMap((event) =>
          event.partIndex === partIndex && event.playbackLaneId !== undefined ? [event.playbackLaneId] : [],
        ),
      ),
    ].sort(),
  );
}

/** Prime the cache on `before`, then require the incremental `after` to equal a stateless build. */
function expectIncrementalEqualsFull(
  before: Score,
  after: Score,
  options: TimelineOptions = {},
  cache?: TimelineCache,
) {
  const shared = cache ?? createTimelineCache();
  generateTimeline(before, { ...options, cache: shared });
  const incremental = generateTimeline(after, { ...options, cache: shared });
  expect(incremental).toEqual(generateTimeline(after, options));
  expect(incremental.playbackLaneIds).toEqual(scannedLaneIds(incremental, after.parts.length + 1));
  return incremental;
}

describe("incremental timeline cache", () => {
  it("matches a full rebuild after a note edit", () => {
    const score = fixture("orchestral-layout");
    const partIndex = score.parts.findLastIndex((part) => part.measures.some((measure) => soundingEvent(measure)));
    expectIncrementalEqualsFull(score, editFirstNote(score, partIndex));
  });

  it("matches a full rebuild after a note edit under fermata holds", () => {
    const score = fixture("fermatas");
    expectIncrementalEqualsFull(score, editFirstNote(score, 0));
  });

  it("reuses parts whose ties continue across jumps", () => {
    const score = fixture("cross-jump-ties");
    const cache = createTimelineCache();
    const edited = editFirstNote(score, 0);
    expectIncrementalEqualsFull(score, edited, {}, cache);
    // Same parts and timing with a different chord-lane request: every part is reused from the cache.
    const options = { includeGlobalChords: false };
    expect(generateTimeline(edited, { ...options, cache })).toEqual(generateTimeline(edited, options));
  });

  it("matches a full rebuild after tempo and swing edits", () => {
    const score = fixture("tempo-markings");
    const after = editGlobal(score, (measures) => {
      measures[0]!.tempos = [
        { bpm: 92, value: { base: "quarter" }, swing: { mode: "swing", subdivision: "eighth", ratio: [2, 1] } },
      ];
    });
    expectIncrementalEqualsFull(score, after);
  });

  it("matches a full rebuild after repeat and volta edits", () => {
    const score = fixture("repeats-alternate-endings-simple");
    const withoutEndings = editGlobal(score, (measures) => {
      for (const measure of measures) delete measure.ending;
    });
    expectIncrementalEqualsFull(score, withoutEndings);
    const extraRepeat = editGlobal(score, (measures) => {
      measures[0]!.repeatStart = {};
      measures[0]!.repeatEnd = { times: 2 };
    });
    expectIncrementalEqualsFull(score, extraRepeat);
    expectIncrementalEqualsFull(score, score, { expandRepeats: false });
  });

  it("matches a full rebuild after instrument program changes", () => {
    const score = fixture("parts");
    const cache = createTimelineCache();
    const before = { partPrograms: score.parts.map(() => 0) };
    generateTimeline(score, { ...before, cache });
    const after: TimelineOptions = {
      partPrograms: score.parts.map((_, index) => (index === 0 ? 40 : 0)),
      instrumentPrograms: new Map([[1, new Map([["initial", 73]])]]),
    };
    expect(generateTimeline(score, { ...after, cache })).toEqual(generateTimeline(score, after));
  });

  it("matches a full rebuild after parts are added and removed", () => {
    const score = fixture("parts");
    const [first, ...rest] = score.parts;
    const copy: Part = { ...structuredClone(first!), id: "inserted" };
    expectIncrementalEqualsFull(score, withParts(score, [copy, first!, ...rest]));
    expectIncrementalEqualsFull(score, withParts(score, rest));
  });

  it("reuses the whole timeline when only the mixer changes", () => {
    const score = fixture("parts");
    const cache = createTimelineCache();
    const diagnostics: unknown[] = [];
    const before = generateTimeline(score, { cache });
    const muted: Score = { ...score, mixer: { channels: { [score.parts[0]!.id!]: { muted: true } } } };
    const after = generateTimeline(muted, { cache, onDiagnostic: (diagnostic) => diagnostics.push(diagnostic) });
    expect(after).toBe(before);
    expect(after).toEqual(generateTimeline(muted));
    expect(diagnostics).toEqual(before.diagnostics);
  });

  it("rebuilds when layout groups that shape section dynamics change", () => {
    const score = fixture("orchestral-layout");
    expect(score.layouts?.length).toBeGreaterThan(0);
    expectIncrementalEqualsFull(score, { ...score, layouts: [] });
  });

  it("matches a full rebuild after edits under glissandos and jumps", () => {
    for (const name of ["glissando", "glissando-repeat-return", "jumps-ds-al-coda"]) {
      const score = fixture(name);
      expectIncrementalEqualsFull(score, editFirstNote(score, 0));
    }
  });

  it("moves unchanged parts to new channels when an earlier part gains lanes", () => {
    const voices = fixture("multiple-voices");
    const [first] = voices.parts;
    const score = withParts(voices, [first!, { ...structuredClone(first!), id: "second" }]);
    const measure = structuredClone(first!.measures[0]!);
    measure.dynamics![0]!.staff = 1;
    const split = withParts(score, [{ ...first!, measures: [measure, ...first!.measures.slice(1)] }, score.parts[1]!]);
    const channelsOf = (timeline: ReturnType<typeof generateTimeline>) =>
      new Set(timeline.events.filter((event) => event.partIndex === 1).map((event) => event.channel));
    const cache = createTimelineCache();
    const before = generateTimeline(score, { cache });
    const after = expectIncrementalEqualsFull(score, split, {}, cache);
    expect(channelsOf(after)).not.toEqual(channelsOf(before));
    expect(after.playbackLaneIds![0]!.length).toBeGreaterThan(before.playbackLaneIds![0]!.length);
  });

  it("orders exact cross-part ties by part index", () => {
    const voices = fixture("multiple-voices");
    const [first] = voices.parts;
    const score = withParts(voices, [first!, { ...structuredClone(first!), id: "second" }]);
    const { events } = generateTimeline(score);
    const ties = events.slice(1).filter((event, index) => compareEvents(events[index]!, event) === 0);
    expect(ties.some((event) => event.partIndex === 1)).toBe(true);
    events.slice(1).forEach((event, index) => {
      if (compareEvents(events[index]!, event) === 0)
        expect(events[index]!.partIndex).toBeLessThanOrEqual(event.partIndex);
    });
  });
});
