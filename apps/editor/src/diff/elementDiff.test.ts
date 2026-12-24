import { describe, expect, it } from "vitest";
import type { DisplayList, RenderCommand } from "@viritura/renderer";
import { computeElementDiff } from "./elementDiff";
import { semanticDiff } from "./semanticDiff";
import type { MnxDocument } from "./semanticDiffHelpers";

type Tagged = readonly [id: string, command: RenderCommand];
const event = (id: string) => `p0/m0/s0/${id}`;
const glyph = (x: number, codepoint = 0xe0a4): RenderCommand => ({
  type: "DrawGlyph",
  x,
  y: 40,
  size: 20,
  color: "#000000",
  codepoint,
  font: "Bravura",
});
const stem = (x: number): RenderCommand => ({
  type: "DrawLine",
  x1: x,
  x2: x,
  y1: 20,
  y2: 40,
  width: 1,
  color: "#000000",
});
const beam = (left: number, right: number, y = 19): RenderCommand => ({
  type: "DrawPolygon",
  points: [
    [left, y],
    [right, y],
    [right, y + 3],
    [left, y + 3],
  ],
  color: "#000000",
});
const tie: RenderCommand = {
  type: "DrawFilledBezier",
  x1: 10,
  y1: 40,
  x2: 20,
  y2: 40,
  ocx1: 13,
  ocy1: 43,
  ocx2: 17,
  ocy2: 43,
  icx1: 13,
  icy1: 42,
  icx2: 17,
  icy2: 42,
  color: "#000000",
};

function document(): MnxDocument {
  const content = ["a", "b", "c", "d"].map((id) => ({
    id,
    duration: { base: "eighth" },
    notes: [{ id: `${id}n`, pitch: { step: "C", octave: 4 } }],
  }));
  return {
    parts: [{ id: "piano", measures: [{ sequences: [{ content }], beams: [{ events: ["a", "b", "c", "d"] }] }] }],
  };
}

function layout(tagged: Tagged[], selectionGroups?: DisplayList["selectionGroups"]): DisplayList {
  return {
    width: 100,
    height: 100,
    selectionGroups,
    elementIds: tagged.map(([id]) => id),
    commands: tagged.map(([, command]) => command),
  };
}

function diff(a: MnxDocument, b: MnxDocument, original: DisplayList, modified: DisplayList) {
  return computeElementDiff(semanticDiff(a, b), a, b, original, modified);
}

describe("notation ink comparison", () => {
  it("clips a beam-break highlight to the missing connection and colors just its two stems on both sides", () => {
    const a = document();
    const b = document();
    b.parts![0]!.measures[0]!.beams = [{ events: ["a", "b"] }, { events: ["c", "d"] }];
    const before = "p0/m0/beam0";
    const after = "p0/m0/beam1";
    const [sa, sb, sc, sd] = [10, 20, 30, 40].map(stem);
    const connected = beam(9.5, 40.5);
    const source = layout(
      [
        [before, sa!],
        [before, sb!],
        [before, sc!],
        [before, sd!],
        [before, connected],
      ],
      [{ elementId: before, memberIds: ["a", "b", "c", "d"].map(event) }],
    );
    const proposed = layout(
      [
        [before, sa!],
        [before, sb!],
        [before, beam(9.5, 20.5)],
        [after, sc!],
        [after, sd!],
        [after, beam(29.5, 40.5)],
      ],
      [
        { elementId: before, memberIds: ["a", "b"].map(event) },
        { elementId: after, memberIds: ["c", "d"].map(event) },
      ],
    );

    const change = diff(a, b, source, proposed);
    expect(change.original.marks.get(0)).toEqual([
      { command: sb },
      { command: sc },
      { command: connected, clip: [19.5, 30.5] },
    ]);
    expect(change.modified.marks.get(0)).toEqual([{ command: sb }, { command: sc }]);
    expect(change.original.unmatched.size + change.modified.unmatched.size).toBe(0);

    const joined = diff(b, a, proposed, source);
    expect(joined.modified.marks.get(0)).toEqual(change.original.marks.get(0));
  });

  it("colors only the altered chord glyphs and the added articulation and tie", () => {
    const a = document();
    const b = document();
    const first = b.parts![0]!.measures[0]!.sequences![0]!.content[0]!;
    first.notes![0]!.pitch.alter = 1;
    first.notes![0]!.ties = [{ target: "bn" }];
    first.markings = { staccato: true };
    const head = glyph(10);
    const sharp = glyph(6, 0xe262);
    const staccato = glyph(11, 0xe4a2);
    const base: Tagged[] = [
      [`${event("a")}/n0`, head],
      [`${event("b")}/n0`, glyph(20)],
    ];
    const old = layout(base);
    const proposed = layout([
      ...base,
      [`${event("a")}/acc0`, sharp],
      [`${event("a")}/art-staccato`, staccato],
      ["tie/an/bn", tie],
    ]);

    const change = diff(a, b, old, proposed);
    expect(change.original.marks.get(0)).toEqual([{ command: head }]);
    expect(change.modified.marks.get(0)?.map(({ command }) => command)).toEqual(
      expect.arrayContaining([head, sharp, staccato, tie]),
    );
    expect(change.modified.marks.get(0)).toHaveLength(4);
    expect(change.modified.unmatched.size).toBe(0);
  });

  it("colors a changed note-level slide without the unchanged notehead", () => {
    const a = document();
    const b = document();
    a.parts![0]!.measures[0]!.sequences![0]!.content[0]!.notes![0]!.markings = { slideIn: { type: "upward" } };
    b.parts![0]!.measures[0]!.sequences![0]!.content[0]!.notes![0]!.markings = {
      slideIn: { type: "downward" },
      slideOut: { type: "doit" },
    };
    const head = glyph(10);
    const oldSlide = glyph(4, 0xe8d2);
    const newSlide = glyph(4, 0xe8d3);
    const doit = glyph(16, 0xe5d5);
    const change = diff(
      a,
      b,
      layout([
        [`${event("a")}/n0`, head],
        [`${event("a")}/n0/slideIn`, oldSlide],
      ]),
      layout([
        [`${event("a")}/n0`, head],
        [`${event("a")}/n0/slideIn`, newSlide],
        [`${event("a")}/n0/slideOut`, doit],
      ]),
    );
    expect(change.original.marks.get(0)).toEqual([{ command: oldSlide }]);
    expect(change.modified.marks.get(0)).toEqual([{ command: newSlide }, { command: doit }]);
    expect(change.original.unmatched.size + change.modified.unmatched.size).toBe(0);
  });

  it("colors a note enclosure through its notehead", () => {
    const a = document();
    const b = document();
    b.parts![0]!.measures[0]!.sequences![0]!.content[0]!.notes![0]!.markings = {
      enclosure: { symbol: "parentheses" },
    };
    const head = glyph(10);
    const paren = glyph(6, 0xe26a);
    const change = diff(
      a,
      b,
      layout([[`${event("a")}/n0`, head]]),
      layout([
        [`${event("a")}/n0`, head],
        [`${event("a")}/n0`, paren],
      ]),
    );
    expect(change.modified.marks.get(0)).toEqual([{ command: head }, { command: paren }]);
    expect(change.modified.unmatched.size).toBe(0);
  });

  it("matches an explicit note-to-rest edit and falls back only in an unresolved measure", () => {
    const a = document();
    const b = document();
    const before = a.parts![0]!.measures;
    const after = b.parts![0]!.measures;
    const sequence = after[0]!.sequences![0]!;
    sequence.content[0] = { id: "a", duration: { base: "eighth" }, rest: {} };
    before.push({ dynamics: [] });
    after.push({ dynamics: [{ value: "f" }] });
    const head = glyph(10);
    const rest = glyph(10, 0xe4e6);
    const result = diff(a, b, layout([[`${event("a")}/n0`, head]]), layout([[event("a"), rest]]));
    expect(result.original.marks.get(0)).toContainEqual({ command: head });
    expect(result.modified.marks.get(0)).toEqual([{ command: rest }]);
    expect([...result.modified.unmatched]).toEqual([1]);
  });

  it("collects the unresolved measure's own ink for the halo fallback, scoped to its part", () => {
    const a = document();
    const b = document();
    a.parts![0]!.measures.push({ dynamics: [] });
    b.parts![0]!.measures.push({ dynamics: [{ value: "f" }] });
    const changed = glyph(60);
    const otherPart = glyph(60);
    const unchangedMeasure = glyph(10);
    const result = diff(
      a,
      b,
      layout([]),
      layout([
        ["p0/m1/s0/x", changed],
        ["p1/m1/s0/x", otherPart],
        [event("a"), unchangedMeasure],
        ["m1/barline", stem(80)],
      ]),
    );
    expect(result.modified.fallback.get(1)).toEqual([{ command: changed }]);
    expect(result.modified.fallback.has(0)).toBe(false);
  });
});
