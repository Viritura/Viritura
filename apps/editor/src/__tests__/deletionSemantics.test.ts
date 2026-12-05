import { describe, expect, it, vi } from "vitest";
import { walkSequenceEvents, type NoteEvent, type Score } from "@viritura/core";
import { computeDeleteSelection } from "../commands/deletion";
import type { Selection } from "../store/selectionStore";
import { getEventAtLocation, resolveEventLocation } from "../score/ElementPath";
import { DeltaSerializer, serializeMnx } from "@viritura/format";
import { createHistoryStore } from "../store/historyStore";
import { current, isDraft } from "immer";

vi.mock("immer", async (importOriginal) => {
  const actual = await importOriginal<typeof import("immer")>();
  return { ...actual, current: vi.fn(actual.current) };
});

function note(id: string): NoteEvent {
  return {
    type: "event",
    id,
    duration: { base: "half" },
    notes: [{ id: `${id}-note`, pitch: { step: "C", octave: 4 } }],
  };
}

function fixture(): Score {
  return {
    mnx: { version: 1 },
    global: { measures: [{ time: { count: 4, unit: 4 } }] },
    parts: [{ id: "one", measures: [{ sequences: [{ content: [note("a"), note("b")] }] }] }],
  };
}

function events(score: Score): NoteEvent[] {
  return [...walkSequenceEvents(score.parts[0]!.measures[0]!.sequences[0]!.content)].map(({ event }) => event);
}

describe("shared deletion semantics", () => {
  it.each(["event", "chord", "grace", "measure"] as const)(
    "shares untouched measures and incrementally publishes %s deletion with global fermatas",
    (kind) => {
      const score = fixture();
      score.global.measures[0]!.fermatas = [{ id: "hold", position: { fraction: [0, 1] } }];
      const part = score.parts[0]!;
      score.global.measures.push({});
      part.measures.push({ sequences: [{ content: [note("later")] }] });
      score.parts.push({ id: "untouched", measures: structuredClone(part.measures) });
      if (kind === "chord") events(score)[1]!.notes!.push({ id: "chord-note", pitch: { step: "E", octave: 4 } });
      if (kind === "grace") {
        part.measures[0]!.sequences[0]!.content.splice(1, 0, { type: "grace", content: [note("g")] });
      }
      const selection: Selection =
        kind === "measure"
          ? { kind: "measure", startPartIndex: 0, endPartIndex: 0, startMeasure: 0, endMeasure: 0 }
          : {
              kind: "single",
              elementId: kind === "chord" ? "p0/m0/s0/b/n0" : kind === "grace" ? "p0/m0/s0/b/grace/g" : "p0/m0/s0/b",
            };
      const serializer = new DeltaSerializer();
      const before = serializer.serialize(score).json;
      const result = computeDeleteSelection(score, selection);
      if (result.kind === "noop") throw new Error("Expected deletion");
      expect(result.score.global).toBe(score.global);
      expect(result.score.parts[1]).toBe(score.parts[1]);
      expect(result.score.parts[0]!.measures[1]).toBe(part.measures[1]);
      const delta = serializer.prepare(result.score);
      expect(delta.structuralChange).toBe(false);
      expect(delta.changedGlobalMeasures).toEqual([]);
      expect(delta.changedPartMeasures).toEqual(new Map([[0, [0]]]));
      expect(Object.keys(JSON.parse(serializer.buildPatch([], delta.changedPartMeasures)).partMeasures)).toEqual(["0"]);
      const after = serializer.assemble(result.score);
      expect(JSON.parse(after)).toEqual(serializeMnx(result.score));
      expect(JSON.stringify(serializeMnx(score))).toBe(before);
      const history = createHistoryStore(before, { current: undefined });
      history.getState().pushState(after, "Delete selection");
      expect(history.getState().undo()).toBe(before);
      expect(history.getState().redo()).toBe(after);
    },
  );

  it("repairs incoming references across bars without drafting unrelated events", () => {
    const score = fixture();
    const incoming = note("incoming");
    incoming.notes![0]!.ties = [{ target: "b-note" }, { lv: true }];
    incoming.slurs = [{ target: "b", endNote: "b-note" }];
    score.global.measures.push({});
    score.parts[0]!.measures.push({ sequences: [{ content: [incoming] }] });
    let unrelatedDurationReads = 0;
    const unrelatedDuration: NoteEvent["duration"] = { base: "quarter" };
    const unrelated: NoteEvent = {
      ...note("unrelated"),
      get duration() {
        unrelatedDurationReads++;
        return unrelatedDuration;
      },
      get slurs() {
        if (isDraft(this)) throw new Error("Unrelated events must not be drafted for reference cleanup");
        return undefined;
      },
    };
    score.parts.push({ id: "other", measures: [{ sequences: [{ content: [unrelated] }] }] });
    const result = computeDeleteSelection(score, { kind: "single", elementId: "p0/m0/s0/b" });
    if (result.kind !== "single") throw new Error("Expected deletion");
    expect(result.score.parts[1]).toBe(score.parts[1]);
    expect(unrelatedDurationReads).toBe(0);
    const repaired = result.score.parts[0]!.measures[1]!.sequences[0]!.content[0];
    expect(repaired).toMatchObject({ notes: [{ ties: [{ lv: true }] }], slurs: [{ target: "b" }] });
    expect(incoming.notes![0]!.ties).toHaveLength(2);
    expect(incoming.slurs![0]!.endNote).toBe("b-note");
  });

  it("repairs references held by another part, even when the edited part has none", () => {
    const score = fixture();
    const holder = note("holder");
    holder.notes![0]!.ties = [{ target: "b-note" }];
    holder.slurs = [{ target: "b", startNote: "b-note" }];
    score.parts.push({ id: "other", measures: [{ sequences: [{ content: [holder] }] }] });
    const result = computeDeleteSelection(score, { kind: "single", elementId: "p0/m0/s0/b" });
    if (result.kind !== "single") throw new Error("Expected deletion");
    const repaired = result.score.parts[1]!.measures[0]!.sequences[0]!.content[0] as NoteEvent;
    expect(repaired.notes![0]!.ties).toBeUndefined();
    expect(repaired.slurs).toEqual([{ target: "b" }]);
    expect(holder.notes![0]!.ties).toEqual([{ target: "b-note" }]);
  });

  it("skips part snapshots when no part references a deleted note", () => {
    const score = fixture();
    score.global.measures.push({});
    score.parts[0]!.measures.push({ sequences: [{ content: [note("later")] }] });
    score.parts.push({ id: "other", measures: structuredClone(score.parts[0]!.measures) });
    vi.mocked(current).mockClear();
    const result = computeDeleteSelection(score, { kind: "single", elementId: "p0/m0/s0/b" });
    if (result.kind !== "single") throw new Error("Expected deletion");
    const partSnapshots = vi
      .mocked(current)
      .mock.calls.filter(([value]) => typeof value === "object" && "measures" in value);
    expect(partSnapshots).toEqual([]);
    expect(events(result.score)[1]!.rest).toBeDefined();
  });

  it.each(["p0/m0/s0/b", "p0/m0/s0/b/n0"])("removes incoming ties when deleting a whole event via %s", (elementId) => {
    const score = fixture();
    events(score)[0]!.notes![0]!.ties = [{ target: "b-note" }, { lv: true }];
    const result = computeDeleteSelection(score, { kind: "single", elementId });
    if (result.kind !== "single") throw new Error("Expected event deletion");
    expect(events(result.score)[0]!.notes![0]!.ties).toEqual([{ lv: true }]);
    expect(events(result.score)[1]!.rest).toBeDefined();
    expect(events(score)[0]!.notes![0]!.ties).toEqual([{ target: "b-note" }, { lv: true }]);
  });

  it("removes incoming ties when deleting a grace note", () => {
    const score = fixture();
    const sequence = score.parts[0]!.measures[0]!.sequences[0]!;
    events(score)[0]!.notes![0]!.ties = [{ target: "g-note" }];
    sequence.content.splice(1, 0, { type: "grace", content: [note("g")] });
    const result = computeDeleteSelection(score, { kind: "single", elementId: "p0/m0/s0/b/grace/g" });
    if (result.kind !== "single") throw new Error("Expected grace note deletion");
    expect(events(result.score)[0]!.notes![0]!.ties).toBeUndefined();
    expect(events(score)[0]!.notes![0]!.ties).toEqual([{ target: "g-note" }]);
  });

  it("cleans ties across bars for multi-note deletion while retaining unrelated ties", () => {
    const score = fixture();
    const first = events(score)[0]!;
    first.notes![0]!.ties = [{ target: "b-note" }, { target: "c-note" }, { target: "keep-note" }];
    score.global.measures.push({});
    score.parts[0]!.measures.push({ sequences: [{ content: [note("c"), note("keep")] }] });
    const result = computeDeleteSelection(score, {
      kind: "multi",
      elementIds: ["p0/m0/s0/b", "p0/m1/s0/c"],
    });
    if (result.kind !== "multi") throw new Error("Expected multi-note deletion");
    expect(events(result.score)[0]!.notes![0]!.ties).toEqual([{ target: "keep-note" }]);
    expect(first.notes![0]!.ties).toHaveLength(3);
  });

  it("selects a surviving replacement rest inside the original tuplet", () => {
    const score = fixture();
    score.parts[0]!.measures[0]!.sequences[0]!.content = [
      {
        type: "tuplet",
        inner: { duration: { base: "half" }, multiple: 3 },
        outer: { duration: { base: "half" }, multiple: 2 },
        content: [note("a"), note("b"), note("c")],
      },
      note("outside"),
    ];
    const result = computeDeleteSelection(score, { kind: "single", elementId: "p0/m0/s0/b" });
    if (result.kind !== "single") throw new Error("Expected event deletion");
    expect(result.nextSelection.kind).toBe("select");
    if (result.nextSelection.kind !== "select") throw new Error("Expected rest selection");
    const location = resolveEventLocation(result.nextSelection.elementId, result.score);
    if (!location) throw new Error("Selection must resolve in the new score");
    expect(location.tupletIndex).toBe(0);
    expect(getEventAtLocation(result.score, location)).toMatchObject({ type: "event", rest: {} });
  });

  it("keeps rectangular condensed-staff clearing canonical instead of broadcasting to other sources", () => {
    const score = fixture();
    score.parts.push({ ...structuredClone(score.parts[0]!), id: "two" });
    score.layouts = [{ id: "condensed", content: [{ type: "staff", sources: [{ part: "one" }, { part: "two" }] }] }];
    score.scores = [{ layout: "condensed" }];
    const result = computeDeleteSelection(score, {
      kind: "measure",
      startPartIndex: 0,
      endPartIndex: 0,
      startStaffIndex: 0,
      endStaffIndex: 0,
      startMeasure: 0,
      endMeasure: 0,
    });
    if (result.kind !== "measure") throw new Error("Expected bar clearing");
    expect(result.score.parts[0]!.measures[0]!.sequences[0]!.content).toEqual([]);
    expect(result.score.parts[1]).toEqual(score.parts[1]);
  });
  it.each([false, true])("routes condensed bar-rest fermatas with source isolation=%s", (expanded) => {
    const score = fixture();
    score.parts[0]!.measures[0]!.sequences = [{ content: [], fullMeasure: { fermata: {} } }];
    score.parts.push(structuredClone(score.parts[0]!));
    score.parts[1]!.id = "two";
    score.layouts = [{ id: "condensed", content: [{ type: "staff", sources: [{ part: "one" }, { part: "two" }] }] }];
    score.scores = [{ name: "Condensed", layout: "condensed" }];
    const result = computeDeleteSelection(score, {
      kind: "single",
      elementId: "p0/m0/s0/__auto_m0_v0_e0/ferm",
      ...(expanded && { measureAnchor: { partIndex: 0, staffIndex: 1, measureIndex: 0, isExpansion: true } }),
    });
    if (result.kind !== "single") throw new Error("Expected fermata deletion");
    for (const [index, part] of result.score.parts.entries()) {
      expect(part.measures[0]!.sequences[0]!.fullMeasure?.fermata).toEqual(expanded && index === 1 ? {} : undefined);
    }
  });
  it.each(["note", "rest", "tuplet", "grace", "bar-rest"] as const)(
    "removes a %s fermata without removing its owner",
    (attachment) => {
      for (const multi of [false, true]) {
        const score = fixture();
        const sequence = score.parts[0]!.measures[0]!.sequences[0]!;
        events(score)[0]!.fermata = {};
        let id = "p0/m0/s0/a/ferm";
        if (attachment === "rest") {
          delete events(score)[0]!.notes;
          events(score)[0]!.rest = {};
        } else if (attachment === "tuplet") {
          sequence.content = [
            {
              type: "tuplet",
              inner: { duration: { base: "half" }, multiple: 3 },
              outer: { duration: { base: "half" }, multiple: 2 },
              content: [note("a"), note("b"), note("c")],
            },
          ];
          events(score)[0]!.fermata = {};
        } else if (attachment === "grace") {
          delete events(score)[0]!.fermata;
          sequence.content.unshift({ type: "grace", content: [{ ...note("g"), fermata: {} }] });
          id = "p0/m0/s0/a/grace/g/ferm";
        } else if (attachment === "bar-rest") {
          sequence.content = [];
          sequence.fullMeasure = { visualDuration: { base: "whole" }, fermata: {} };
          id = "p0/m0/s0/__auto_m0_v0_e0/ferm";
        }
        const original = structuredClone(score);
        const selection: Selection = multi
          ? { kind: "multi", elementIds: [id, id] }
          : { kind: "single", elementId: id };
        const result = computeDeleteSelection(score, selection);
        if (result.kind === "noop") throw new Error(`Expected ${attachment} fermata removal`);
        const expected = structuredClone(original);
        const expectedSequence = expected.parts[0]!.measures[0]!.sequences[0]!;
        if (attachment === "bar-rest") delete expectedSequence.fullMeasure!.fermata;
        else delete events(expected)[0]!.fermata;
        expect(result.score).toEqual(expected);
        expect(score).toEqual(original);
        expect(computeDeleteSelection(result.score, selection)).toEqual({ kind: "noop" });
      }
    },
  );

  it("removes mixed fermatas and noteheads before note indices change", () => {
    const score = fixture();
    events(score)[0]!.fermata = {};
    events(score)[0]!.notes!.push({ pitch: { step: "E", octave: 4 } });
    const result = computeDeleteSelection(score, {
      kind: "multi",
      elementIds: ["p0/m0/s0/a/ferm", "p0/m0/s0/a/n0", "p0/m0/s0/b"],
    });
    if (result.kind !== "multi") throw new Error("Expected mixed deletion");
    expect(events(result.score)[0]!.fermata).toBeUndefined();
    expect(events(result.score)[0]!.notes?.[0]?.pitch.step).toBe("E");
    expect(events(result.score)[1]!.rest).toBeDefined();
  });

  it("coalesces multiple ordinal annotations before indices shift", () => {
    const score = fixture();
    score.parts[0]!.measures[0]!.expressions = [
      { position: { fraction: [0, 1] }, value: "one" },
      { position: { fraction: [1, 4] }, value: "two" },
      { position: { fraction: [1, 2] }, value: "keep" },
    ];
    const result = computeDeleteSelection(score, {
      kind: "multi",
      elementIds: ["p0/m0/expr0", "p0/m0/expr1", "p0/m0/expr0"],
    });
    if (result.kind !== "multi") throw new Error("Expected annotation deletion");
    expect(result.score.parts[0]!.measures[0]!.expressions?.map((value) => value.value)).toEqual(["keep"]);
    expect(events(result.score)).toEqual(events(score));
  });

  it.each(["slur", "tie"] as const)("removes selected %s connectors without removing endpoints", (kind) => {
    const score = fixture();
    const source = events(score)[0]!;
    if (kind === "slur") source.slurs = [{ target: "b" }];
    else source.notes![0]!.ties = [{ target: "b-note" }];
    const id = kind === "slur" ? "slur/a/b" : "tie/a-note/b-note";
    for (const multi of [false, true]) {
      const selection: Selection = multi ? { kind: "multi", elementIds: [id] } : { kind: "single", elementId: id };
      const result = computeDeleteSelection(score, selection);
      if (result.kind === "noop") throw new Error("Expected connector removal");
      expect(events(result.score)[0]!.notes).toHaveLength(1);
      expect(events(result.score)[1]!.notes).toHaveLength(1);
      expect(events(result.score)[0]!.slurs).toBeUndefined();
      expect(events(result.score)[0]!.notes![0]!.ties).toBeUndefined();
    }
  });

  it("does not publish an already-empty bar clearing", () => {
    const score = fixture();
    score.parts[0]!.measures[0]!.sequences[0] = { content: [], fullMeasure: { visualDuration: { base: "whole" } } };
    expect(
      computeDeleteSelection(score, {
        kind: "measure",
        startPartIndex: 0,
        endPartIndex: 0,
        startMeasure: 0,
        endMeasure: 0,
        startStaffIndex: 0,
        endStaffIndex: 0,
      }),
    ).toEqual({ kind: "noop" });
  });
});
