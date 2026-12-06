/**
 * DeltaSerializer tests — incremental full-JSON assembly and patch building.
 *
 * The delta serializer must produce byte-identical output to a full
 * serializeMnx() while only re-serializing changed measures. It also exposes
 * buildPatch(), which assembles the WASM patch JSON ({ globalMeasures,
 * partMeasures }) directly from its per-measure caches.
 */

import { afterEach, describe, it, expect, vi } from "vitest";
import { parseMnx } from "../mnx/parser";
import { serializeMnx, serializePartMeasureObj } from "../mnx/serializer";
import { DeltaSerializer } from "../mnx/deltaSerializer";
import type { Score, NoteEvent } from "@viritura/core";
import { setKeySignature } from "@viritura/core";
import * as core from "@viritura/core";
import * as fs from "node:fs";
import * as path from "node:path";
import { mnxFixtures, notationFixturesDir } from "./mnxCorpus";

/** Find the first NoteEvent in a score and return a mutation locator. */
function firstNoteEvent(score: Score): { partIndex: number; measureIndex: number } | null {
  for (let pi = 0; pi < score.parts.length; pi++) {
    const measures = score.parts[pi]!.measures;
    for (let mi = 0; mi < measures.length; mi++) {
      for (const seq of measures[mi]!.sequences) {
        for (const item of seq.content) {
          if (item.type === "event") return { partIndex: pi, measureIndex: mi };
        }
      }
    }
  }
  return null;
}

/**
 * Raise the first note of the first event in one part-measure by an octave, cloning only
 * the path from the Score root down to that measure (structural sharing — the
 * way Immer produces edits, so the DeltaSerializer's ref checks see exactly one
 * changed measure).
 */
function raiseFirstNote(score: Score, partIndex: number, measureIndex: number): Score {
  const part = score.parts[partIndex]!;
  const measure = part.measures[measureIndex]!;
  const seq = measure.sequences[0]!;
  const ev = seq.content.find((c) => c.type === "event") as NoteEvent;
  const note0 = ev.notes![0]!;

  const newNote = { ...note0, pitch: { ...note0.pitch, octave: note0.pitch.octave + 1 } };
  const newEv: NoteEvent = { ...ev, notes: [newNote, ...ev.notes!.slice(1)] };
  const newContent = seq.content.map((c) => (c === ev ? newEv : c));
  const newSeq = { ...seq, content: newContent };
  const newMeasure = { ...measure, sequences: [newSeq, ...measure.sequences.slice(1)] };
  const newMeasures = part.measures.map((m, i) => (i === measureIndex ? newMeasure : m));
  const newPart = { ...part, measures: newMeasures };
  const newParts = score.parts.map((p, i) => (i === partIndex ? newPart : p));
  return { ...score, parts: newParts };
}

function fermataScore(): Score {
  const score = parseMnx(JSON.parse(fs.readFileSync(path.join(notationFixturesDir, "c-major-scale.mnx"), "utf-8")));
  score.global.measures.forEach((measure, index) => {
    measure.fermatas = [{ id: `fermata-${index}`, position: { fraction: [5, 8] }, multiplier: 2 }];
  });
  const firstEvent = score.parts[0]!.measures[0]!.sequences[0]!.content[0]!;
  if (firstEvent.type !== "event") throw new Error("Expected the scale fixture to start with a note.");
  firstEvent.fermata = { duration: "long", symbol: "square" };
  score.parts.push({ ...structuredClone(score.parts[0]!), id: "second-part" });
  return score;
}

describe("DeltaSerializer incremental assembly", () => {
  afterEach(() => vi.restoreAllMocks());

  it("projects only an edited measure for global fermatas and retains raw patch semantics", () => {
    const source = fermataScore();
    const before = structuredClone(source);
    const delta = new DeltaSerializer();
    expect(delta.serialize(source).json).toBe(JSON.stringify(serializeMnx(source)));
    const project = vi.spyOn(core, "materializeGlobalFermataMeasure");
    const edited = raiseFirstNote(source, 0, 1);
    const prepared = delta.prepare(edited);
    const patch = JSON.parse(delta.buildPatch(prepared.changedGlobalMeasures, prepared.changedPartMeasures));

    expect(delta.assemble(edited)).toBe(JSON.stringify(serializeMnx(edited)));
    expect(project).toHaveBeenCalledTimes(1);
    expect(project).toHaveBeenCalledWith(edited, 0, 1);
    expect(patch.partMeasures["0"]["1"]).toEqual(serializePartMeasureObj(edited.parts[0]!.measures[1]!));
    expect(source).toEqual(before);
  });

  it("rebuilds fermata projections when inherited staff meters or global time change", () => {
    let score = fermataScore();
    const delta = new DeltaSerializer();
    delta.serialize(score);
    const measure = {
      ...score.parts[0]!.measures[0]!,
      staffMeters: [{ staff: 1, meter: { count: 6, unit: 8 }, synchronization: "fitMeasure" as const }],
    };
    score = {
      ...score,
      parts: [{ ...score.parts[0]!, measures: [measure, ...score.parts[0]!.measures.slice(1)] }, score.parts[1]!],
    };
    expect(delta.serialize(score).json).toBe(JSON.stringify(serializeMnx(score)));
    score = raiseFirstNote(score, 0, 1);
    expect(delta.serialize(score).json).toBe(JSON.stringify(serializeMnx(score)));
    score = {
      ...score,
      global: {
        ...score.global,
        measures: [{ ...score.global.measures[0]!, time: { count: 3, unit: 4 } }, ...score.global.measures.slice(1)],
      },
    };
    expect(delta.serialize(score).json).toBe(JSON.stringify(serializeMnx(score)));
  });

  it("reprojects changed tuplet and full-measure-rest carriers without modifying the score", () => {
    let score = fermataScore();
    const delta = new DeltaSerializer();
    delta.serialize(score);
    const measure = structuredClone(score.parts[0]!.measures[1]!);
    const sequence = measure.sequences[0]!;
    sequence.content = [
      {
        type: "tuplet",
        inner: { duration: { base: "quarter" }, multiple: 3 },
        outer: { duration: { base: "quarter" }, multiple: 2 },
        content: sequence.content.slice(0, 3),
      },
      sequence.content[3]!,
    ];
    score = {
      ...score,
      parts: [{ ...score.parts[0]!, measures: [score.parts[0]!.measures[0]!, measure] }, score.parts[1]!],
    };
    expect(delta.serialize(score).json).toBe(JSON.stringify(serializeMnx(score)));

    const restMeasure = {
      ...measure,
      sequences: [{ content: [], fullMeasure: { visualDuration: { base: "whole" as const } } }],
    };
    score = {
      ...score,
      parts: [{ ...score.parts[0]!, measures: [score.parts[0]!.measures[0]!, restMeasure] }, score.parts[1]!],
    };
    const before = structuredClone(score);
    expect(delta.serialize(score).json).toBe(JSON.stringify(serializeMnx(score)));
    expect(score).toEqual(before);
  });

  it("invalidates projections for fermata changes, removal, part reordering, and explicit reset", () => {
    let score = fermataScore();
    const delta = new DeltaSerializer();
    delta.serialize(score);
    score = {
      ...score,
      global: {
        ...score.global,
        measures: score.global.measures.map((measure) => ({
          ...measure,
          fermatas: [{ id: "replacement", position: { fraction: [0, 1] }, multiplier: 3 }],
        })),
      },
    };
    expect(delta.serialize(score).json).toBe(JSON.stringify(serializeMnx(score)));
    score = raiseFirstNote(score, 0, 1);
    expect(delta.serialize(score).json).toBe(JSON.stringify(serializeMnx(score)));
    score = { ...score, parts: [...score.parts].reverse() };
    expect(delta.serialize(score).json).toBe(JSON.stringify(serializeMnx(score)));
    score = {
      ...score,
      global: { ...score.global, measures: score.global.measures.map((measure) => ({ ...measure, fermatas: [] })) },
    };
    expect(delta.serialize(score).json).toBe(JSON.stringify(serializeMnx(score)));
    delta.invalidate();
    expect(delta.serialize(score).json).toBe(JSON.stringify(serializeMnx(score)));
  });

  it("forces a relayout for house-style edits and removing bar-number overrides", () => {
    const source = parseMnx({
      mnx: { version: 1 },
      global: { measures: [{ time: { count: 4, unit: 4 } }] },
      parts: [{ measures: [{ sequences: [] }] }],
    });
    const delta = new DeltaSerializer();
    delta.serialize(source);
    const edited: Score = { ...source, barNumbers: { frequency: "everyBar", italic: false } };
    const result = delta.serialize(edited);
    expect(result.structuralChange).toBe(true);
    expect(result.changedGlobalMeasures).toEqual([]);
    expect(result.json).toBe(JSON.stringify(serializeMnx(edited)));
    expect(delta.serialize(source).structuralChange).toBe(true);
  });

  it("includes the automatic barline and key change in the same incremental patch", () => {
    const score = parseMnx({
      mnx: { version: 1 },
      global: { measures: [{ key: { fifths: 0 } }, {}] },
      parts: [{ measures: [{ sequences: [] }, { sequences: [] }] }],
    });
    const delta = new DeltaSerializer();
    delta.serialize(score);

    const result = delta.serialize(setKeySignature(score, 1, { fifths: 2 }));
    const patch = JSON.parse(delta.buildPatch(result.changedGlobalMeasures, result.changedPartMeasures));

    expect(result.changedGlobalMeasures).toEqual([0, 1]);
    expect(patch.globalMeasures).toMatchObject({
      "0": { barline: { type: "double" } },
      "1": { key: { fifths: 2 } },
    });
  });

  for (const file of mnxFixtures) {
    it(
      `assembles byte-identical full JSON for ${file.name}`,
      () => {
        const raw = fs.readFileSync(file.path, "utf-8");
        const score = parseMnx(JSON.parse(raw));

        const delta = new DeltaSerializer();
        const expected = JSON.stringify(serializeMnx(score));

        // First serialize (cold cache) must match.
        expect(delta.serialize(score).json).toBe(expected);
        // Second serialize (warm cache, no changes) must also match.
        expect(delta.serialize(score).json).toBe(expected);
      },
      file.timeout,
    );
  }

  it("re-serializes only changed measures and matches full output", () => {
    const raw = fs.readFileSync(path.join(notationFixturesDir, "c-major-scale.mnx"), "utf-8");
    let score = parseMnx(JSON.parse(raw));
    const loc = firstNoteEvent(score);
    expect(loc).not.toBeNull();

    const delta = new DeltaSerializer();
    delta.serialize(score); // prime cache

    // Mutate one note's pitch in one measure (structural sharing).
    score = raiseFirstNote(score, loc!.partIndex, loc!.measureIndex);

    const result = delta.serialize(score);
    expect(result.json).toBe(JSON.stringify(serializeMnx(score)));
    expect(result.structuralChange).toBe(false);
    // Exactly the one mutated part-measure should be reported as changed.
    const changed = result.changedPartMeasures.get(loc!.partIndex) ?? [];
    expect(changed).toContain(loc!.measureIndex);
  });

  it("prepares a patch before assembling byte-identical full JSON", () => {
    const raw = fs.readFileSync(path.join(notationFixturesDir, "c-major-scale.mnx"), "utf-8");
    let score = parseMnx(JSON.parse(raw));
    const loc = firstNoteEvent(score)!;
    const delta = new DeltaSerializer();
    delta.serialize(score);

    score = raiseFirstNote(score, loc.partIndex, loc.measureIndex);
    const prepared = delta.prepare(score);
    const patch = delta.buildPatch(prepared.changedGlobalMeasures, prepared.changedPartMeasures);

    expect(JSON.parse(patch).partMeasures?.[String(loc.partIndex)]?.[String(loc.measureIndex)]).toBeDefined();
    expect(delta.assemble(score)).toBe(JSON.stringify(serializeMnx(score)));
  });

  it("ignores model key-order differences when a snapshot is re-parsed", () => {
    const raw = fs.readFileSync(path.join(notationFixturesDir, "c-major-scale.mnx"), "utf-8");
    const score = parseMnx(JSON.parse(raw));
    const delta = new DeltaSerializer();
    delta.serialize(score);

    const reordered = structuredClone(score);
    const loc = firstNoteEvent(reordered)!;
    const measure = reordered.parts[loc.partIndex]!.measures[loc.measureIndex]!;
    reordered.parts[loc.partIndex]!.measures[loc.measureIndex] = Object.fromEntries(
      Object.entries(measure).reverse(),
    ) as typeof measure;
    const globalMeasure = reordered.global.measures[0]!;
    reordered.global.measures[0] = Object.fromEntries(Object.entries(globalMeasure).reverse()) as typeof globalMeasure;

    const result = delta.serialize(reordered);
    expect(result.changedGlobalMeasures).toEqual([]);
    expect(result.changedPartMeasures.size).toBe(0);
    expect(result.json).toBe(JSON.stringify(serializeMnx(score)));
  });

  it("buildPatch emits only the changed measures' MNX JSON", () => {
    const raw = fs.readFileSync(path.join(notationFixturesDir, "c-major-scale.mnx"), "utf-8");
    let score = parseMnx(JSON.parse(raw));
    const loc = firstNoteEvent(score)!;

    const delta = new DeltaSerializer();
    delta.serialize(score);

    score = raiseFirstNote(score, loc.partIndex, loc.measureIndex);

    const result = delta.serialize(score);
    const patch = JSON.parse(delta.buildPatch(result.changedGlobalMeasures, result.changedPartMeasures)) as {
      partMeasures?: Record<string, Record<string, unknown>>;
    };

    // The patch's part-measure entry must equal the full serializer's output
    // for that exact measure.
    const full = JSON.parse(JSON.stringify(serializeMnx(score))) as {
      parts: { measures: unknown[] }[];
    };
    const patched = patch.partMeasures?.[String(loc.partIndex)]?.[String(loc.measureIndex)];
    expect(patched).toEqual(full.parts[loc.partIndex]!.measures[loc.measureIndex]);
  });

  it("detects a part-level kit edit (notehead) as a structural change", () => {
    // A kit edit (e.g. changing a kit-component's notehead) is part-level, not
    // measure data. It must still register so the engine re-layouts; otherwise
    // the serializer returns the stale cached JSON and the edit never reaches
    // the renderer. Regression for kit changes being invisible to the delta.
    let score = parseMnx({
      mnx: { version: 1 },
      global: { measures: [{ time: { count: 4, unit: 4 } }] },
      parts: [
        {
          kit: { snare: { staffPosition: 0, notehead: { shape: "x" } } },
          measures: [{ sequences: [] }],
        },
      ],
    });

    const delta = new DeltaSerializer();
    delta.serialize(score); // prime cache

    // Change one kit-component's notehead (structural sharing down to the kit).
    const part = score.parts[0]!;
    const newKit = { ...part.kit!, snare: { ...part.kit!.snare!, notehead: { shape: "triangleDown" as const } } };
    const newPart = { ...part, kit: newKit };
    score = { ...score, parts: [newPart] };

    const result = delta.serialize(score);
    expect(result.structuralChange).toBe(true);
    // And the emitted JSON reflects the new notehead (not the stale cache).
    expect(result.json).toBe(JSON.stringify(serializeMnx(score)));
    expect(JSON.parse(result.json)).toMatchObject({
      parts: [{ kit: { snare: { notehead: { shape: "triangleDown" } } } }],
    });
  });

  it("detects chord visibility and instrument identity edits as structural changes", () => {
    const raw = fs.readFileSync(path.join(notationFixturesDir, "c-major-scale.mnx"), "utf-8");
    let score = parseMnx(JSON.parse(raw));
    const delta = new DeltaSerializer();
    delta.serialize(score);

    for (const chordSymbolVisibility of ["show", "hide", "auto", undefined] as const) {
      score = {
        ...score,
        parts: score.parts.map((part, index) => (index === 0 ? { ...part, chordSymbolVisibility } : part)),
      };
      const result = delta.serialize(score);
      expect(result.structuralChange).toBe(true);
      expect(result.changedPartMeasures.size).toBe(0);
      expect(result.json).toBe(JSON.stringify(serializeMnx(score)));
      expect(delta.serialize(score).structuralChange).toBe(false);
    }

    for (const instrumentId of ["keyboard.piano", "wind.flutes.flute"]) {
      score = {
        ...score,
        parts: score.parts.map((part, index) =>
          index === 0
            ? {
                ...part,
                _x: { ...part._x, viritura: { ...part._x?.viritura, instrumentId } },
              }
            : part,
        ),
      };
      const result = delta.serialize(score);
      expect(result.structuralChange).toBe(true);
      expect(result.json).toBe(JSON.stringify(serializeMnx(score)));
    }
  });
});

describe("DeltaSerializer root extensions", () => {
  it("carries a time signature style change into the published JSON", () => {
    const raw = fs.readFileSync(path.join(notationFixturesDir, "c-major-scale.mnx"), "utf-8");
    const score = parseMnx(JSON.parse(raw));

    const delta = new DeltaSerializer();
    const before = delta.serialize(score);
    expect(before.json).not.toContain("timeSignatures");

    // The settings panel edits the score root, sharing every measure.
    const restyled: Score = { ...score, timeSignatures: { score: { scale: 1.5 } } };
    const after = delta.serialize(restyled);

    expect(after.json).toContain('"timeSignatures":{"score":{"scale":1.5}}');
    expect(after.json).toBe(JSON.stringify(serializeMnx(restyled)));
    expect(after.structuralChange).toBe(false);
    expect(after.timeSignatureSettingsChange).toBe(true);
    expect(JSON.parse(delta.buildPatch([], new Map(), true)).timeSignatures).toEqual(restyled.timeSignatures);
  });
});
