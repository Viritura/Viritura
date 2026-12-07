import {
  DURATION_BEATS,
  midiToPitch,
  pitchToMidi,
  reduceFraction,
  resolveChordSymbol,
  resolveChordSymbolDegrees,
  walkSequenceEvents,
  type ChordSymbol,
  type Duration,
  type NoteEvent,
  type Part,
  type Score,
  type SequenceContent,
  type SupportedChordSymbol,
} from "@viritura/core";
import { resolveActiveTime, resolvePartStaffMeterTable } from "../staffMeterTiming";
import { playbackInstruments, playbackInstrumentKeyAt, type InstrumentPrograms } from "../instrumentPlayback";
import { stringVoicing } from "./stringVoicing";

export interface SlashPlaybackOptions {
  accompanimentSeed?: string;
  partPrograms?: number[];
  instrumentPrograms?: InstrumentPrograms;
}

type Fraction = readonly [number, number];
interface Harmony {
  measure: number;
  beat: number;
  symbol: ChordSymbol;
}
interface Generation {
  score: Score;
  part: Part;
  partIndex: number;
  measureIndex: number;
  staff: number;
  scale: Fraction;
  pulseScale: Fraction;
  origin: number;
  originFraction?: Fraction;
  bassState: { pitch?: number };
  voicings: Map<string, number[]>;
  seed: string;
  options: SlashPlaybackOptions;
  harmony: readonly Harmony[];
}

function add(a: Fraction, b: Fraction): Fraction {
  return reduceFraction(a[0] * b[1] + b[0] * a[1], a[1] * b[1]);
}

function multiply(a: Fraction, b: Fraction): Fraction {
  return reduceFraction(a[0] * b[0], a[1] * b[1]);
}

function value(fraction: Fraction): number {
  return fraction[0] / fraction[1];
}

function durationFraction(duration: Duration): Fraction {
  const base = DURATION_BEATS[duration.base];
  const denominator = 2 ** (duration.dots ?? 0);
  return reduceFraction(base * (2 * denominator - 1) * 1024, denominator * 1024);
}

function timedContent(event: NoteEvent, beats: Fraction): SequenceContent {
  for (const [base, duration] of Object.entries(DURATION_BEATS)) {
    if (value(beats) === duration) return { ...event, duration: { base: base as Duration["base"] } };
  }
  return {
    type: "tuplet",
    outer: { duration: { base: "quarter" }, multiple: beats[0] },
    inner: { duration: { base: "quarter" }, multiple: beats[1] },
    content: [{ ...event, duration: { base: "quarter" } }],
  };
}

function isSlashEvent(event: NoteEvent): boolean {
  return !event.rest && !!event.notes?.length && event.notes.every((note) => note.notehead?.shape === "slash");
}

function hash(text: string): number {
  let result = 2166136261;
  for (let i = 0; i < text.length; i++) result = Math.imul(result ^ text.charCodeAt(i), 16777619);
  return result >>> 0;
}

function harmonyAt(run: Generation, beat: number): Harmony | undefined {
  return run.harmony.findLast(
    (point) => point.measure < run.measureIndex || (point.measure === run.measureIndex && point.beat <= beat + 1e-9),
  );
}

function instrumentAt(run: Generation, beat: number): { id: string; program: number } {
  const key = playbackInstrumentKeyAt(run.part, run.measureIndex, beat);
  const instrument = playbackInstruments(run.part).find((instrument) => instrument.key === key)?.part;
  return {
    id: instrument?._x?.viritura?.instrumentId ?? run.part._x?.viritura?.instrumentId ?? "",
    program:
      run.options.instrumentPrograms?.get(run.partIndex)?.get(key) ??
      (key === "initial" ? run.options.partPrograms?.[run.partIndex] : undefined) ??
      instrument?._x?.viritura?.midiProgram ??
      run.part._x?.viritura?.midiProgram ??
      -1,
  };
}

function roleAt(run: Generation, beat: number): "bass" | "guitar" | "piano" {
  const { id, program } = instrumentAt(run, beat);
  if (
    id === "strings.contrabass" ||
    id.startsWith("strings.contrabass.") ||
    id === "pluck.bass" ||
    id.startsWith("pluck.bass.") ||
    (program >= 32 && program <= 39)
  )
    return "bass";
  if (id === "pluck.guitar" || id.startsWith("pluck.guitar.") || (program >= 24 && program <= 31)) return "guitar";
  return "piano";
}

function tuningAt(run: Generation, beat: number): number[] {
  let tuning: number[] | undefined;
  for (let index = 0; index <= run.measureIndex; index++) {
    const configs = [...(run.part.measures[index]?.stringConfigs ?? [])].sort(
      (a, b) => value(a.position?.fraction ?? [0, 1]) - value(b.position?.fraction ?? [0, 1]),
    );
    for (const setting of configs) {
      if (index < run.measureIndex || value(setting.position?.fraction ?? [0, 1]) * 4 <= beat) {
        tuning = setting.config.strings.map((string) => pitchToMidi(string.pitch));
      }
    }
  }
  if (tuning?.length === 0) throw new Error("Slash playback requires at least one configured string.");
  return tuning ?? (roleAt(run, beat) === "bass" ? [43, 38, 33, 28] : [64, 59, 55, 50, 45, 40]);
}

function bassPitch(chord: SupportedChordSymbol, tuning: readonly number[], seed: number, previous?: number): number {
  const lowest = Math.min(...tuning);
  const root = lowest + ((chord.bassPitchClass - (lowest % 12) + 12) % 12);
  const tones = chord.pitchClasses.flatMap((pitch) => {
    const low = lowest + ((pitch - (lowest % 12) + 12) % 12);
    return [low, low + 12].filter((note) => note <= Math.min(127, lowest + 24));
  });
  if (previous !== undefined && seed % 4 !== 0) {
    const close = tones.filter((pitch) => pitch !== previous && Math.abs(pitch - previous) <= 5);
    if (close.length) return close[seed % close.length]!;
  }
  return seed % 4 === 0 ? root : (tones[seed % tones.length] ?? root);
}

function notesAt(run: Generation, beat: number, free: boolean): number[] {
  const point = harmonyAt(run, beat);
  if (!point) return [];
  const chord = resolveChordSymbol(point.symbol);
  if (chord.status !== "supported") return [];
  const role = roleAt(run, beat);
  const seed = hash(`${run.seed}:${run.part.id ?? run.partIndex}:${run.measureIndex}:${beat}`);
  if (role === "bass") {
    const tuning = tuningAt(run, beat);
    let pitch = bassPitch(chord, tuning, 0);
    if (!free || Math.abs(beat - point.beat) < 1e-9) {
      run.bassState.pitch = pitch;
      return [pitch];
    }
    const next = run.harmony.find(
      (candidate) =>
        candidate.measure > run.measureIndex || (candidate.measure === run.measureIndex && candidate.beat > beat),
    );
    const time = resolveActiveTime(run.score.global.measures, run.measureIndex);
    if (
      next &&
      ((next.measure === run.measureIndex && next.beat - beat <= 1) ||
        (next.measure === run.measureIndex + 1 && next.beat === 0 && beat >= (time.count * 4) / time.unit - 1))
    ) {
      const nextChord = resolveChordSymbol(next.symbol);
      if (nextChord.status === "supported") {
        const target = bassPitch(nextChord, tuning, 0);
        pitch = target + (seed % 2 === 0 ? -1 : 1);
        if (pitch < Math.min(...tuning)) pitch += 12;
        run.bassState.pitch = pitch;
        return [pitch];
      }
    }
    pitch = bassPitch(chord, tuning, seed || 1, run.bassState.pitch);
    run.bassState.pitch = pitch;
    return [pitch];
  }
  if (role === "guitar") {
    const tuning = tuningAt(run, beat);
    const key = JSON.stringify([chord, tuning]);
    let shape = run.voicings.get(key);
    if (!shape) {
      shape = stringVoicing(chord, resolveChordSymbolDegrees(point.symbol), tuning);
      run.voicings.set(key, shape);
    }
    const eighth = (beat / value(run.pulseScale)) * 2;
    const upstroke = free && Math.abs(eighth - Math.round(eighth)) < 1e-9 && Math.round(eighth) % 2 === 1;
    // An upstroke catches only the treble strings.
    return upstroke ? [...shape].sort((a, b) => a - b).slice(-Math.min(shape.length, 4)) : shape;
  }
  const degrees = resolveChordSymbolDegrees(point.symbol);
  const bass = 48 + chord.bassPitchClass;
  const guideTones = [degrees.get(3), degrees.get(7)].flatMap((tones) =>
    (tones ?? []).map((interval) => {
      const pitch = 48 + ((chord.rootPitchClass + interval) % 12);
      return pitch < bass ? pitch + 12 : pitch;
    }),
  );
  const upper = chord.pitchClasses.map((pitch) => 60 + pitch);
  return [...new Set([bass, ...guideTones, ...upper])];
}

// Common eighth-note strumming patterns, one attack flag per eighth of a 4/4 bar.
// Unflagged eighths sustain the previous strum.
const STRUM_PATTERNS: readonly (readonly boolean[])[] = [
  [true, false, true, true, false, true, true, true],
  [true, false, true, true, true, false, true, true],
  [true, false, true, false, true, true, true, true],
];

function strumAttacks(run: Generation, eighth: number): boolean {
  const pattern = STRUM_PATTERNS[hash(`${run.seed}:${run.part.id ?? run.partIndex}:strum`) % STRUM_PATTERNS.length]!;
  return pattern[eighth % pattern.length]!;
}

function generatedEvent(
  source: NoteEvent,
  pitches: readonly number[],
  id: string,
  short: boolean,
  final: boolean,
): NoteEvent {
  const event: NoteEvent = {
    type: "event",
    id,
    duration: source.duration,
    staff: source.staff,
    markings: short ? { ...source.markings, staccato: source.markings?.staccato ?? {} } : source.markings,
    fermata: final ? source.fermata : undefined,
    notes: pitches.map((pitch, index) => ({ id: `${id}:n${index}`, pitch: midiToPitch(pitch) })),
  };
  if (pitches.length === 0) event.rest = {};
  return event;
}

function realizeEvent(run: Generation, event: NoteEvent, start: Fraction, length: Fraction): SequenceContent[] {
  const free = event.notes?.every((note) => note.notehead?._x?.viritura?.slashNotation === "free") ?? false;
  const startBeat = value(start);
  const endBeat = startBeat + value(length);
  const boundaries: Fraction[] = [start, add(start, length)];
  if (free) {
    const globalStart = run.origin + startBeat * value(run.scale);
    const globalEnd = run.origin + endBeat * value(run.scale);
    for (let tick = Math.floor((globalStart / value(run.pulseScale)) * 2) + 1; ; tick++) {
      const pulse = multiply(run.pulseScale, [tick, 2]);
      if (value(pulse) >= globalEnd - 1e-9) break;
      const role = roleAt(run, value(pulse));
      if (role === "guitar" ? !strumAttacks(run, tick) : tick % 2 !== 0) continue;
      const origin = run.originFraction ?? [0, 1];
      boundaries.push(multiply(add(pulse, [-origin[0], origin[1]]), [run.scale[1], run.scale[0]]));
    }
  }
  for (const point of run.harmony) {
    const beat = (point.beat - run.origin) / value(run.scale);
    if (point.measure === run.measureIndex && beat > startBeat && beat < endBeat) {
      const origin = run.originFraction ?? [0, 1];
      boundaries.push(
        multiply(add(multiply(point.symbol.position.fraction, [4, 1]), [-origin[0], origin[1]]), [
          run.scale[1],
          run.scale[0],
        ]),
      );
    }
  }
  boundaries.sort((a, b) => value(a) - value(b));
  const result: SequenceContent[] = [];
  for (let index = 0; index < boundaries.length - 1; index++) {
    const at = boundaries[index]!;
    const until = boundaries[index + 1]!;
    const duration = add(until, [-at[0], at[1]]);
    if (duration[0] <= 0) continue;
    const beat = run.origin + value(at) * value(run.scale);
    const pitches = !free && index > 0 ? [] : notesAt(run, beat, free);
    const sourceId = event.id ?? `slash:${run.partIndex}:${run.measureIndex}:${run.staff}:${startBeat}`;
    const id = index === 0 ? sourceId : `${sourceId}:comp:${index}`;
    result.push(
      timedContent(
        generatedEvent(event, pitches, id, free && roleAt(run, beat) === "piano", index === boundaries.length - 2),
        duration,
      ),
    );
  }
  return result;
}

function realizeContent(run: Generation, content: readonly SequenceContent[]): SequenceContent[] {
  let cursor: Fraction = [0, 1];
  return content.flatMap((item): SequenceContent[] => {
    if (item.type === "event") {
      const length = durationFraction(item.duration);
      const start = cursor;
      cursor = add(cursor, length);
      return isSlashEvent(item) ? realizeEvent(run, item, start, length) : [item];
    }
    if (item.type === "space") cursor = add(cursor, multiply(item.duration, [4, 1]));
    if (item.type === "tuplet") {
      const outer = multiply(durationFraction(item.outer.duration), [item.outer.multiple, 1]);
      const inner = multiply(durationFraction(item.inner.duration), [item.inner.multiple, 1]);
      const origin = add(run.originFraction ?? [0, 1], multiply(cursor, run.scale));
      const nested = {
        ...run,
        origin: value(origin),
        originFraction: origin,
        scale: multiply(run.scale, [outer[0] * inner[1], outer[1] * inner[0]]),
      };
      cursor = add(cursor, outer);
      return [{ ...item, content: realizeContent(nested, item.content) }];
    }
    if (item.type === "tremolo")
      cursor = add(cursor, multiply(durationFraction(item.outer.duration), [item.outer.multiple, 1]));
    return [item];
  });
}

const realizedScores = new WeakMap<Score, { key: string; score: Score }>();

/** Playback-only notes; the authored score, slash pitches and notation remain untouched. */
export function realizeSlashPlayback(score: Score, options: SlashPlaybackOptions = {}): Score {
  const seed = options.accompanimentSeed?.split(/[\\/]/).at(-1) || "Untitled";
  const key = JSON.stringify([
    seed,
    options.partPrograms,
    [...(options.instrumentPrograms ?? [])].map(([part, programs]) => [part, [...programs]]),
  ]);
  const cached = realizedScores.get(score);
  if (cached?.key === key) return cached.score;
  const harmony = score.global.measures
    .flatMap((measure, index) =>
      (measure.chordSymbols ?? []).map((symbol) => ({
        measure: index,
        beat: value(symbol.position.fraction) * 4,
        symbol,
      })),
    )
    .sort((a, b) => a.measure - b.measure || a.beat - b.beat);
  const parts = score.parts.map((part, partIndex) => {
    if (
      part.kit ||
      !part.measures.some((measure) =>
        measure.sequences.some((sequence) => [...walkSequenceEvents(sequence.content, [], isSlashEvent)].length > 0),
      )
    ) {
      return part;
    }
    const meters = resolvePartStaffMeterTable(part, score.global.measures);
    const bassStates = new Map<string, { pitch?: number }>();
    const voicings = new Map<string, number[]>();
    return {
      ...part,
      measures: part.measures.map((measure, measureIndex) => ({
        ...measure,
        sequences: measure.sequences.map((sequence, sequenceIndex) => {
          const voice = `${sequence.staff ?? 1}:${sequence.voice ?? sequenceIndex}`;
          const bassState = bassStates.get(voice) ?? {};
          bassStates.set(voice, bassState);
          const ratio = meters[measureIndex]?.get(sequence.staff ?? 1)?.ratioToGlobal;
          const scale: Fraction = ratio ? [ratio.num, ratio.den] : [1, 1];
          return {
            ...sequence,
            content: realizeContent(
              {
                score,
                part,
                partIndex,
                measureIndex,
                staff: sequence.staff ?? 1,
                origin: 0,
                bassState,
                voicings,
                scale,
                pulseScale: scale,
                seed,
                options,
                harmony,
              },
              sequence.content,
            ),
          };
        }),
      })),
    };
  });
  const realized = parts.every((part, index) => part === score.parts[index]) ? score : { ...score, parts };
  realizedScores.set(score, { key, score: realized });
  return realized;
}
