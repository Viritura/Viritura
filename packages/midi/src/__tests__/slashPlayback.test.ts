import { describe, expect, it } from "vitest";
import { parseChordSymbolText, type NoteEvent, type Score, type SlashNotation } from "@viritura/core";
import { createTimelineCache, generatePerformanceEvents, generateTimeline } from "../index";

function slash(mode: SlashNotation = "free", base: NoteEvent["duration"]["base"] = "whole"): NoteEvent {
  return {
    type: "event",
    id: "slash",
    duration: { base },
    notes: [
      { pitch: { step: "C", octave: 7 }, notehead: { shape: "slash", _x: { viritura: { slashNotation: mode } } } },
    ],
  };
}

function score(program = 0, mode: SlashNotation = "free"): Score {
  return {
    mnx: { version: 1 },
    global: {
      measures: [
        { time: { count: 4, unit: 4 }, chordSymbols: [parseChordSymbolText("C7", { fraction: [0, 1] })] },
        { chordSymbols: [parseChordSymbolText("F7", { fraction: [0, 1] })] },
      ],
    },
    parts: [
      {
        id: "comp",
        name: "Comp",
        _x: { viritura: { midiProgram: program } },
        measures: [0, 1].map((index) => ({ sequences: [{ content: [{ ...slash(mode), id: `slash${index}` }] }] })),
      },
    ],
  };
}

const options = { includeGlobalChords: false, humanizeTiming: false, accompanimentSeed: "practice.mnx" };
function onsets(input: Score, seed = options.accompanimentSeed) {
  return generateTimeline(input, { ...options, accompanimentSeed: seed }).events.filter(
    (event) => event.type === "noteOn",
  );
}

describe("slash accompaniment", () => {
  it("generates piano comp inside free slashes without changing authored pitches", () => {
    const input = score();
    const original = structuredClone(input);
    const notes = onsets(input);
    expect(new Set(notes.map((note) => note.scoreBeat))).toEqual(new Set([0, 1, 2, 3, 4, 5, 6, 7]));
    expect(notes.every((note) => note.midiNote >= 48 && note.midiNote < 72)).toBe(true);
    expect(input).toEqual(original);
  });

  it("preserves written attacks and stops at a chord change without adding an attack", () => {
    const input = score(0, "rhythm");
    input.global.measures[0]!.chordSymbols!.push(parseChordSymbolText("Dm7", { fraction: [1, 2] }));
    const notes = onsets(input);
    expect(new Set(notes.map((note) => note.scoreBeat))).toEqual(new Set([0, 4]));
    const firstOffs = generateTimeline(input, options).events.filter(
      (event) => event.type === "noteOff" && event.time < 2,
    );
    expect(firstOffs.length).toBeGreaterThan(0);
  });

  it("keeps an explicit slash bass below the piano voicing", () => {
    const input = score(0, "rhythm");
    input.global.measures[0]!.chordSymbols = [parseChordSymbolText("C/G", { fraction: [0, 1] })];
    const shape = onsets(input)
      .filter((note) => note.scoreBeat === 0)
      .map((note) => note.midiNote);
    expect(Math.min(...shape)).toBe(55);
  });

  it("strums tuned guitar shapes in a seeded eighth pattern and uses slash-chord bass in written shapes", () => {
    const input = score(24);
    input.parts[0]!.measures[0]!.stringConfigs = [
      {
        config: {
          strings: [
            { pitch: { step: "E", octave: 4 } },
            { pitch: { step: "B", octave: 3 } },
            { pitch: { step: "G", octave: 3 } },
            { pitch: { step: "D", octave: 3 } },
            { pitch: { step: "A", octave: 2 } },
            { pitch: { step: "D", octave: 2 } },
          ],
        },
      },
    ];
    const strums = new Map<number, number[]>();
    for (const note of onsets(input))
      strums.set(note.scoreBeat!, [...(strums.get(note.scoreBeat!) ?? []), note.midiNote]);
    const attacks = [...strums.keys()].filter((beat) => beat < 4);
    expect(attacks).toHaveLength(6);
    expect(attacks.slice(0, 2)).toEqual([0, 1]);
    const down = strums.get(0)!;
    expect(down.length).toBeGreaterThan(4);
    expect(Math.min(...down)).toBe(48);
    const up = strums.get(attacks.find((beat) => beat % 1 !== 0)!)!;
    expect(up).toHaveLength(4);
    expect(Math.min(...up)).toBeGreaterThan(Math.min(...down));
    const written = score(24, "rhythm");
    written.parts[0]!.measures[0]!.stringConfigs = input.parts[0]!.measures[0]!.stringConfigs;
    written.global.measures[0]!.chordSymbols = [parseChordSymbolText("C7/E", { fraction: [0, 1] })];
    const shape = onsets(written)
      .filter((note) => note.scoreBeat === 0)
      .map((note) => note.midiNote);
    expect(Math.min(...shape) % 12).toBe(4);
    expect(shape.every((pitch) => [0, 4, 7, 10].includes(pitch % 12))).toBe(true);
    expect(shape.length).toBeLessThanOrEqual(6);
  });

  it("walks on quarter beats, approaches the next bass by a semitone, and repeats with the filename seed", () => {
    const input = score(32);
    const notes = onsets(input);
    expect(notes).toHaveLength(8);
    expect(notes[0]!.midiNote % 12).toBe(0);
    expect(Math.abs(notes[3]!.midiNote - notes[4]!.midiNote)).toBe(1);
    expect(onsets(input)).toEqual(notes);
    expect(onsets(input, "/scores/practice.mnx")).toEqual(onsets(input, "C:\\scores\\practice.mnx"));
    expect(onsets(input, "different.mnx").map((note) => note.midiNote)).not.toEqual(notes.map((note) => note.midiNote));
    const cache = createTimelineCache();
    const cached = generateTimeline(input, { ...options, cache });
    expect(generateTimeline(input, { ...options, accompanimentSeed: "different.mnx", cache })).not.toBe(cached);
  });

  it("changes guitar voicings when the configured tuning changes, and uses a five-string bass's low string", () => {
    const guitar = score(24, "rhythm");
    const original = onsets(structuredClone(guitar))
      .filter((note) => note.scoreBeat === 4)
      .map((note) => note.midiNote);
    guitar.parts[0]!.measures[1]!.stringConfigs = [
      {
        config: {
          strings: [
            { pitch: { step: "E", octave: 5 } },
            { pitch: { step: "B", octave: 4 } },
            { pitch: { step: "G", octave: 4 } },
            { pitch: { step: "D", octave: 4 } },
            { pitch: { step: "A", octave: 3 } },
            { pitch: { step: "E", octave: 3 } },
          ],
        },
      },
    ];
    expect(
      onsets(guitar)
        .filter((note) => note.scoreBeat === 4)
        .map((note) => note.midiNote),
    ).toEqual(original.map((pitch) => pitch + 12));
    const bass = score(32);
    bass.parts[0]!.measures[0]!.stringConfigs = [
      {
        config: {
          strings: [
            { pitch: { step: "G", octave: 2 } },
            { pitch: { step: "D", octave: 2 } },
            { pitch: { step: "A", octave: 1 } },
            { pitch: { step: "E", octave: 1 } },
            { pitch: { step: "B", octave: 0 } },
          ],
        },
      },
    ];
    expect(onsets(bass)[0]!.midiNote).toBe(24);
  });

  it("uses the changed instrument rather than the initial program to choose free comping attacks", () => {
    const input = score(24);
    input.parts[0]!._x!.viritura!.instruments = { bass: { instrumentId: "pluck.bass", midiProgram: 32 } };
    input.parts[0]!.measures[0]!.instrumentChanges = [{ position: { fraction: [1, 2] }, instrument: "bass" }];
    const notes = generateTimeline(input, { ...options, partPrograms: [24] }).events.filter(
      (event) => event.type === "noteOn",
    );
    expect([...new Set(notes.filter((note) => note.scoreBeat! < 4).map((note) => note.scoreBeat))]).toEqual([
      0, 1, 1.5, 2, 3,
    ]);
    expect(notes.filter((note) => note.scoreBeat! >= 2).every((note) => note.midiNote < 52)).toBe(true);
  });

  it("shares generated pitches and attacks between browser and native performance", () => {
    const input = score(32);
    const browser = onsets(input).map((note) => [note.midiNote, note.time]);
    const native = generatePerformanceEvents(input, 0, options)
      .filter((event) => event.kind === "noteOn")
      .map((event) => [event.note.pitch, event.time]);
    expect(native).toEqual(browser);
  });

  it("inherits harmony across bars and silences NC without sounding placeholder pitches", () => {
    const input = score();
    input.global.measures[1]!.chordSymbols = [parseChordSymbolText("NC", { fraction: [1, 2] })];
    const notes = onsets(input);
    expect(new Set(notes.map((note) => note.scoreBeat))).toEqual(new Set([0, 1, 2, 3, 4, 5]));
    expect(notes.every((note) => note.midiNote !== 96)).toBe(true);
  });

  it("realizes nested rhythmic slashes at their tuplet attacks", () => {
    const input = score(32, "rhythm");
    input.parts[0]!.measures[0]!.sequences[0]!.content = [
      {
        type: "tuplet",
        outer: { duration: { base: "quarter" }, multiple: 2 },
        inner: { duration: { base: "quarter" }, multiple: 3 },
        content: [0, 1, 2].map((index) => ({ ...slash("rhythm", "quarter"), id: `triplet${index}` })),
      },
    ];
    const notes = onsets(input).filter((note) => note.scoreBeat! < 4);
    expect(notes).toHaveLength(3);
    expect(notes.map((note) => note.scoreBeat)).toEqual([0, 2 / 3, 4 / 3]);
  });
});
