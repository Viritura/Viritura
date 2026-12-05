/**
 * MIDI timeline generator — converts a Score into a time-ordered sequence
 * of MIDI noteOn/noteOff events with absolute timestamps.
 *
 * The generator is stateless and deterministic: the same Score always
 * produces the same MidiTimeline.
 *
 * Algorithm:
 * 1. Expand repeats and jumps into a linear measure order
 * 2. Build a tempo map from the expanded global measures
 * 3. For each part, walk the expanded measures and emit MIDI events
 * 4. Resolve ties (suppress intermediate noteOn/noteOff pairs)
 * 5. Sort all events by time
 */

/* eslint-disable max-lines -- The ornament-expansion cluster (kit roll,
   single/multi-note tremolo, trill, grace, tuplet) is mutually recursive with
   processNoteEvent/processContentItem and shares a dozen module-private
   helpers (eventTime, eventSeconds, timingHumanize, pitchToMidi, …). Splitting
   it out would require exporting those internals and create circular imports —
   more risk than the ~10-line overage warrants. Revisit if the timing/event
   helpers are first promoted to their own sibling. */

import type {
  Score,
  GlobalMeasure,
  NoteEvent,
  Sequence,
  SequenceContent,
  Duration,
  TimeSignature,
  Grace,
  Note,
  KitNote,
  Pitch,
  Step,
  Octave,
} from "@viritura/core";
import { pitchToMidi, isRest, SHARP_ORDER, FLAT_ORDER, listInstrumentChanges } from "@viritura/core";
import { expandMeasureOrder, scorePlaybackItinerary } from "./repeatExpansion";
import { beatInPlayedSpan, playedSpansContinue, realizeNavigation, type PlayedMeasureSpan } from "./navigation";
import { durationBeats } from "./durationBeats";
import {
  cachedPart,
  cachedTimeline,
  createTimelineCache,
  enterContext,
  expandRepeatsCached,
  measureSpansCached,
  replayPart,
  storePart,
  storeTimeline,
  unchangedTimeline,
  type TimelineCache,
  type TimelineInput,
} from "./timelineCache";
import { applyGlissandoPlayback } from "./glissandoPlayback";
import { withSoundingNotes } from "./unpitchedNoteheads";
import { compileChordPlayback, chordMidiEvents } from "./chordPlayback";
import { analyzeImpliedSectionDynamics, type ImpliedSectionDynamicAnchor } from "./sectionDynamics";
import { buildHoldSchedule, fermataResumeBeat, type HoldSchedule, type MeasureHold } from "./holds";
import { playbackGlobalMeasures } from "./cadenzaTiming";
import { collectPartLegatoOut, flushVoiceLegato, flushAllLegato, pushVoiceLegato, resolveVoiceLegato } from "./legato";
import { ARCO_CAPABLE_PROGRAMS, muteFamilyForProgram, applyMeasureTechniques, type TechniqueState } from "./technique";
import {
  crossJumpContinuationKeys,
  recordTieTargets,
  tieContinuesTo,
  tiePlaybackKey,
  type TiePlaybackTargets,
} from "./tiePlayback";
import { resolveActiveTime, resolvePartStaffMeterTable, staffMeterRatioAt } from "./staffMeterTiming";
import {
  applyInstrumentPlayback,
  playbackInstruments,
  playbackInstrumentKeyAt,
  type InstrumentPrograms,
} from "./instrumentPlayback";
export { expandMeasureOrder };
export { durationBeats };

/** GM percussion channel (0-based; channel 10 in 1-based MIDI numbering). */
export const GM_DRUM_CHANNEL = 9;

/**
 * Resolve the effective MIDI note for a pitched note.
 * For pitched notes, returns pitchToMidi(note.pitch).
 */
function noteToMidi(note: Note): number {
  return pitchToMidi(note.pitch);
}

/** Resolve the effective MIDI note for a kit-note via the kitMidiMap. */
function kitNoteToMidi(kn: KitNote, kitMidiMap: ReadonlyMap<string, number>): number {
  return kitMidiMap.get(kn.kitComponent) ?? -1;
}
import type { MidiEvent, MidiTimeline, TempoMapEntry, TimelineDiagnostic } from "./types";
import { tempoMapEntries } from "./tempoMap";
import { buildPlaybackTempoModel } from "./playbackTempo";
import { TempoModel } from "./tempoModel";
import {
  applyArticulationVelocity,
  articulationDurationScale,
  metricAccentOffset,
  velocityHumanize,
  timingHumanize,
} from "./dynamics";
import { noteVelocityAt, emitDynamicsCc11, type DynamicsEnvelope } from "./dynamicsEnvelope";
import { compileDynamicProgram, laneForScope, laneForSequence } from "./dynamicPlayback";
import type { DynamicProgram } from "./dynamicPlayback";
import {
  compilePartRhythm,
  createRhythmContext,
  realizeRhythmEvent,
  type RhythmContext,
  type RhythmProgram,
  type RhythmTimings,
} from "./rhythmRealization";

// ═══════════════════════════════════════════
// Constants
// ═══════════════════════════════════════════

/** Duration per grace note in beats (≈ 32nd note). */
const GRACE_NOTE_BEATS = 0.125;

// ═══════════════════════════════════════════
// Duration helpers
// ═══════════════════════════════════════════

/** Convert a measure-relative fraction (of a whole note) to quarter-note beats. */
export function fractionToBeats(frac: readonly [number, number]): number {
  if (!frac || frac[1] === 0) return 0;
  return (frac[0] / frac[1]) * 4;
}

// ═══════════════════════════════════════════
// Main timeline generator
// ═══════════════════════════════════════════

/** Options for timeline generation. */
export interface TimelineOptions {
  /** Native generation requires a collector when a swing/local-meter scope is unsupported. */
  onDiagnostic?: (diagnostic: TimelineDiagnostic) => void;
  /** GM program number per part index (used for tremolo sound selection). */
  partPrograms?: number[];
  /** Resolved profile programs by part and playback instrument key. */
  instrumentPrograms?: InstrumentPrograms;
  /** Include the global derived Chords stream (default true). Full-score and
   *  current-part extracts include it. Explicit selected-instrument callers
   *  must pass false unless the entire visible score is selected. */
  includeGlobalChords?: boolean;
  /** Expand playback repeats and jumps (default true); false plays measures once in score order. */
  expandRepeats?: boolean;
  /** Disable random attack timing offsets while retaining notation performance. */
  humanizeTiming?: boolean;
  /** Reuse unchanged parts' events from earlier generations of the same score
   *  (see {@link TimelineCache}). Omit for a stateless build. */
  cache?: TimelineCache;
}

/**
 * Per-part shared context threaded through every process* helper.
 * Pulled out so the process* signatures don't carry 13–15 parameters each.
 *
 * `partIndex`/`channel`/`kitMidiMap`/`tieTargets`/
 * `pendingTieOffs`/`out`/`tempoMap` are invariant for the lifetime of a
 * single part's traversal; `gmProgram` follows the active timbre, and per-event state (measureStartTime, beatOffset,
 * baseVelocity, tupletRatio) stays as explicit parameters because it
 * mutates per recursion step.
 */
export interface PartCtx {
  readonly humanizeTiming: boolean;
  rhythm?: RhythmTimings;
  readonly playedSpan?: PlayedMeasureSpan;
  /** Grace anticipation may cross continuous barlines, but not a route entry. */
  readonly graceBoundaryBeat?: number;
  readonly tempoMap: readonly TempoMapEntry[];
  /** Continuous tempo map (single source of timing). Event times are
   *  `model.timeAtBeat(measureStartBeat + beatOffset)`, resolved at sub-bar
   *  granularity so mid-bar tempo changes, rit./accel. and fermata/caesura time
   *  insertions all take effect at any nesting depth (no per-bar quantization). */
  readonly model: TempoModel;
  /** Global quarter-note beat at the current measure's start (the hold-free
   *  beat axis the model integrates over). */
  readonly measureStartBeat: number;
  readonly partIndex: number;
  readonly channel: number;
  readonly pendingTieTargets: TiePlaybackTargets;
  readonly pendingTieOffs: Map<string, MidiEvent>;
  /** Event ids interior to a slur span; their noteOff is deferred and resolved as a legato overlap. */
  readonly legatoOutIds: ReadonlySet<string>;
  /** Deferred legato noteOffs awaiting the next note's onset, bucketed BY VOICE
   *  so a slur in one voice isn't resolved by a note in another. Each off carries
   *  its natural (fallback) time, overwritten on resolution. Threaded across
   *  measures (like `pendingTieOffs`) so slurs cross bar lines. */
  readonly pendingLegato: Map<string, MidiEvent[]>;
  /** Identity of the voice (sequence) currently being processed. Tie and legato
   *  pairing state is keyed by this so a multi-voice part (e.g. piano, two hands
   *  sharing pitches) doesn't cross-contaminate noteOn/noteOff pairing. Mutated
   *  per sequence in processPart. */
  voiceKey: string;
  readonly out: MidiEvent[];
  gmProgram: number;
  /** Optional timbre resolver on the global-measure beat axis. */
  instrumentAtBeatOffset?: (beatOffset: number) => { key: string; program: number };
  /** Meter driving beat semantics (metric accent) for the sequence currently
   *  being processed: the global measure's time signature, or a staff-local
   *  meter's own time signature when the current sequence's staff carries an
   *  effective `_x.viritura.staffMeters` declaration. Mutated per sequence in
   *  `processPart`, mirroring `sequenceStaff`. */
  timeSig: TimeSignature;
  /** Exact ratio scaling this staff's written beats into global-measure-
   *  equivalent beats for absolute playback timing (`1` for an ordinary staff
   *  or a `sharedDuration` staff-local meter; the derived mapping ratio for
   *  `fitMeasure`). Applied in `eventTime`/`eventSeconds` so a `fitMeasure`
   *  staff's notes land at the same wall-clock position other staves'
   *  corresponding beats do, even though its written durations differ.
   *  Mutated per sequence, alongside `timeSig`. */
  staffMeterRatio: number;
  /** Active key signature (circle-of-fifths) at this measure; drives trill auxiliaries. */
  readonly keyFifths: number;
  readonly kitMidiMap: ReadonlyMap<string, number> | undefined;
  /** kit-component-id → GS drum-kit program override (bank 128). Hits on these
   *  components play on a separate drum channel loaded with the given kit, so a
   *  percussion staff can borrow a sound its main kit lacks (e.g. a Tam-tam from
   *  the Ethnic kit). undefined when no component overrides its kit. */
  readonly kitAltProgramMap: ReadonlyMap<string, number> | undefined;
  /** Coupled velocity/CC11 dynamics over time for this part. Velocity is sampled
   *  per note onset; CC11 is emitted separately (see emitDynamicsCc11). */
  dynamicsEnvelope: DynamicsEnvelope;
  playbackLaneId: string;
  readonly dynamicProgram: DynamicProgram;
  sequenceStaff: number;
  sequenceVoice: string;
  /** Seconds per quarter-note beat at this measure's start (for fermata resume). */
  readonly measureSpq: number;
  /** Global holds in measure-relative beats. Carriers overlap the exact
   *  `startBeat` anchor and ring until their last projected hold resumes. */
  readonly fermataGroups: readonly MeasureHold[];
}

/** An empty timeline (no measures / no playable content). */
function emptyTimeline(): MidiTimeline {
  return {
    events: [],
    duration: 0,
    totalBeats: 0,
    tempoMap: [],
    measureStartTimes: [],
    model: TempoModel.build([]),
    measureStartBeats: [],
    expandedMeasureToOriginal: [],
    measureTimeSignatures: [],
    diagnostics: [],
  };
}

/**
 * Generate a MIDI timeline from a Score.
 *
 * @param score - The score to convert
 * @param options - Optional generation options
 * @returns A MidiTimeline with time-sorted events, total duration, and tempo map
 */
export function generateTimeline(inputScore: Score, options?: TimelineOptions): MidiTimeline {
  const cache = options?.cache ?? createTimelineCache();
  const input = options?.cache && timelineInput(inputScore, options);
  // Edits outside the playback inputs (mixer, text, layout) reuse the previous result outright.
  const unchanged = input && emitReused(unchangedTimeline(cache, input), options);
  if (unchanged) return unchanged;
  // Simile marks stand in for earlier bars; substitute the real music before
  // anything downstream reads part measures.
  const score = expandRepeatsCached(cache, inputScore);
  const impliedSectionDynamics = analyzeImpliedSectionDynamics(score, cache.activity);
  const globalMeasures = score.global.measures;
  if (globalMeasures.length === 0) {
    return emptyTimeline();
  }

  // Step 1: Expand repeats/jumps into linear measure order
  const { spans, measureOrder } = playbackOrder(score, options);
  if (measureOrder.length === 0) {
    return emptyTimeline();
  }

  // Step 2: Build the fermata/caesura hold schedule, then the tempo map. The
  // schedule shifts every later measure's start time so holds keep all parts
  // aligned through the pause. Holds depend only on the written measure, so the
  // expanded schedule indexes the written-order one.
  const expandedGlobal = playbackGlobalMeasures(score, measureOrder);
  const writtenHolds = buildHoldSchedule(
    score,
    globalMeasures.map((_, index) => index),
    globalMeasures,
    measureSpansCached(cache, score),
  );
  const holdSchedule = measureOrder.map((measureIndex) => writtenHolds[measureIndex] ?? []);
  // Continuous tempo model + global beat axis (single source of event timing).
  // `measureStartTimes` is derived FROM the model so it matches event timing
  // through sub-bar tempo changes / holds. The legacy `tempoMap` entry array is
  // kept for UI, dynamics, and the score-engine consumers.
  const tempoBuild = buildPlaybackTempoModel(score, measureOrder, holdSchedule);
  const tempoMap = tempoMapEntries(expandedGlobal, tempoBuild);
  const { model, measureStartTimes, measureStartBeats } = tempoBuild;
  // Every score-wide input a part's events depend on. A change re-generates all parts.
  const generation = enterContext(
    cache,
    score.global,
    JSON.stringify([
      timingOptions(options),
      spans ?? measureOrder,
      writtenHolds,
      expandedGlobal.map((measure) => measure.time),
      measureStartBeats,
      measureStartTimes,
    ]),
  );
  const partChannels = allocatePartChannels(score.parts);
  const partKeys = partCacheKeys(score.parts.length, partChannels, impliedSectionDynamics, options);
  const timelineKey = JSON.stringify([options?.includeGlobalChords ?? true, partKeys]);
  const previous = emitReused(cachedTimeline(cache, generation, timelineKey, score.parts), options);
  if (previous) return previous;

  const chords = compileChordPlayback(score, options?.includeGlobalChords);
  const crossJumpContinuations = new Map<number, MidiEvent[]>();
  const timing: TimelineTiming = {
    tempoMap,
    measureStartTimes,
    model,
    measureStartBeats,
    playedSpans: spans,
    rhythm: { sequences: new Map(), diagnostics: [] },
    crossJumpContinuations,
  };

  // Step 3: For each part, generate (or replay) its MIDI events
  const allEvents: MidiEvent[] = [];
  const rhythmDiagnostics = collectPartEvents(
    { score, options, cache, generation, partKeys, partChannels, timing, measureOrder, holdSchedule },
    createRhythmContext(score, writtenHolds),
    impliedSectionDynamics,
    allEvents,
  );

  if (chords) {
    for (const event of chordMidiEvents(chords, measureOrder, tempoBuild)) allEvents.push(event);
  }

  // Step 4: Sort by time, then noteOff before programChange before noteOn at same time.
  // Each part arrives pre-sorted, so this merges runs.
  allEvents.sort(compareEvents);
  const instrumentDiagnostics = applyInstrumentPlayback(
    score,
    allEvents,
    { model, measureStartBeats, measureOrder },
    options?.instrumentPrograms,
    options?.partPrograms,
  );
  const diagnostics = [...instrumentDiagnostics, ...rhythmDiagnostics];
  allEvents.sort(compareEvents);

  const duration = model.timeAtBeat(tempoBuild.totalBeats);

  // Active time signature per expanded measure (for the metronome click grid).
  const measureTimeSignatures = measureOrder.map((origIdx) => {
    const ts = resolveActiveTime(globalMeasures, origIdx);
    return ts;
  });

  const result: MidiTimeline = {
    fermataHolds: fermataHoldsFor(holdSchedule, measureStartBeats),
    events: allEvents,
    duration,
    tempoMap,
    measureStartTimes,
    model,
    totalBeats: tempoBuild.totalBeats,
    measureStartBeats,
    expandedMeasureToOriginal: measureOrder,
    measureTimeSignatures,
    diagnostics,
  };
  const realized = needsNavigation(globalMeasures, spans)
    ? realizeNavigation(result, spans, crossJumpContinuations)
    : { ...result, playedSpans: spans };
  diagnostics.push(...applyGlissandoPlayback(score, realized), ...assignPhysicalMidiChannels(realized.events, score));
  for (const diagnostic of diagnostics) options?.onDiagnostic?.(diagnostic);
  realized.events.sort(compareEvents);
  if (input) storeTimeline(cache, generation, timelineKey, score.parts, realized, diagnostics, input);
  return realized;
}

function needsNavigation(
  globalMeasures: Score["global"]["measures"],
  spans: readonly PlayedMeasureSpan[] | undefined,
): spans is readonly PlayedMeasureSpan[] {
  return (
    !!spans &&
    (globalMeasures.some((measure) => measure.jump !== undefined) ||
      spans.some((span) => span.startBeat > 0 || span.endBeat < span.measureBeats))
  );
}

function fermataHoldsFor(
  holdSchedule: HoldSchedule,
  measureStartBeats: readonly number[],
): MidiTimeline["fermataHolds"] {
  return holdSchedule.flatMap((holds, index) =>
    holds
      .filter((hold) => hold.kind === "fermata")
      .map((hold) => ({
        beat: measureStartBeats[index]! + hold.atBeat,
        extraBeats: hold.extraBeats,
        clickBehavior: hold.clickBehavior ?? "silent",
      })),
  );
}

function timelineInput(score: Score, options: TimelineOptions): TimelineInput {
  return { global: score.global, layouts: score.layouts, parts: score.parts, options: timelineOptionsKey(options) };
}

/** Return a cached result, re-emitting the diagnostics its build reported. */
function emitReused(
  reused: { timeline: MidiTimeline; diagnostics: readonly TimelineDiagnostic[] } | undefined,
  options: TimelineOptions | undefined,
): MidiTimeline | undefined {
  if (!reused) return undefined;
  for (const diagnostic of reused.diagnostics) options?.onDiagnostic?.(diagnostic);
  return reused.timeline;
}

/** Per-part inputs beyond the part itself and the score-wide timing context. */
function partCacheKeys(
  partCount: number,
  partChannels: readonly number[],
  impliedSectionDynamics: ReadonlyMap<number, readonly ImpliedSectionDynamicAnchor[]>,
  options: TimelineOptions | undefined,
): string[] {
  return Array.from({ length: partCount }, (_, partIdx) =>
    JSON.stringify([
      partIdx,
      partChannels[partIdx],
      options?.partPrograms?.[partIdx] ?? -1,
      [...(options?.instrumentPrograms?.get(partIdx) ?? [])],
      impliedSectionDynamics.get(partIdx) ?? [],
    ]),
  );
}

const EVENT_TYPE_ORDER: Record<string, number> = { noteOff: 0, programChange: 1, controlChange: 1, noteOn: 2 };

/** Every option value that shapes the generated events. */
function timelineOptionsKey(options: TimelineOptions): string {
  return JSON.stringify([
    ...timingOptions(options),
    options.includeGlobalChords ?? true,
    options.partPrograms ?? [],
    [...(options.instrumentPrograms ?? [])].map(([partIndex, programs]) => [partIndex, [...programs]]),
  ]);
}

/** Options that change every part's events. */
function timingOptions(options: TimelineOptions | undefined): [expandRepeats: boolean, humanizeTiming: boolean] {
  return [options?.expandRepeats !== false, options?.humanizeTiming !== false];
}

function playbackOrder(
  score: Score,
  options: TimelineOptions | undefined,
): { spans?: PlayedMeasureSpan[]; measureOrder: number[] } {
  if (options?.expandRepeats === false) return { measureOrder: score.global.measures.map((_, index) => index) };
  const spans = scorePlaybackItinerary(score);
  return { spans, measureOrder: spans.map((span) => span.measureIndex) };
}

function compareEvents(a: MidiEvent, b: MidiEvent): number {
  if (Math.abs(a.time - b.time) > 1e-9) return a.time - b.time;
  const aOrder = EVENT_TYPE_ORDER[a.type] ?? 1;
  const bOrder = EVENT_TYPE_ORDER[b.type] ?? 1;
  if (aOrder !== bOrder) return aOrder - bOrder;
  if (a.instrumentChange !== b.instrumentChange) return a.instrumentChange ? -1 : 1;
  return a.midiNote - b.midiNote;
}

/** Inputs shared by every part's generation within one timeline build. */
interface PartGeneration {
  readonly score: Score;
  readonly options: TimelineOptions | undefined;
  readonly cache: TimelineCache;
  readonly generation: number;
  readonly partKeys: readonly string[];
  readonly partChannels: readonly number[];
  readonly timing: TimelineTiming;
  readonly measureOrder: readonly number[];
  readonly holdSchedule: HoldSchedule;
}

/** Append every part's sorted events in score order; returns rhythm diagnostics in part order. */
function collectPartEvents(
  run: PartGeneration,
  rhythmContext: RhythmContext,
  impliedSectionDynamics: ReadonlyMap<number, readonly ImpliedSectionDynamicAnchor[]>,
  allEvents: MidiEvent[],
): TimelineDiagnostic[] {
  const { score, cache, generation, timing } = run;
  const diagnostics: TimelineDiagnostic[] = [];
  score.parts.forEach((part, partIdx) => {
    const key = run.partKeys[partIdx]!;
    const cached = cachedPart(cache, part, generation, key);
    if (cached) {
      replayPart(cached, allEvents, timing.crossJumpContinuations);
      diagnostics.push(...cached.diagnostics);
      return;
    }
    const rhythm = compilePartRhythm(rhythmContext, part, partIdx);
    const partEvents: MidiEvent[] = [];
    const continuations = new Map<number, MidiEvent[]>();
    processPart(
      score,
      partIdx,
      run.options,
      run.partChannels,
      { ...timing, rhythm, crossJumpContinuations: continuations },
      run.measureOrder,
      score.global.measures,
      run.holdSchedule,
      impliedSectionDynamics.get(partIdx) ?? [],
      partEvents,
    );
    partEvents.sort(compareEvents);
    if (run.options?.cache) storePart(cache, part, generation, key, partEvents, continuations, rhythm.diagnostics);
    for (const event of partEvents) allEvents.push(event);
    for (const [expandedIdx, continued] of continuations) {
      const list = timing.crossJumpContinuations.get(expandedIdx) ?? [];
      for (const event of continued) list.push(event);
      timing.crossJumpContinuations.set(expandedIdx, list);
    }
    diagnostics.push(...rhythm.diagnostics);
  });
  return diagnostics;
}

/** Assign one MIDI 1 channel per independent dynamic lane where possible.
 *  Internal SF2 playback ignores this projection and allocates unbounded synth
 *  instances; this mapping is for Web MIDI and future SMF export. */
function assignPhysicalMidiChannels(events: MidiEvent[], score: Score): TimelineDiagnostic[] {
  const melodicChannels = [0, 1, 2, 3, 4, 5, 6, 7, 8, 10, 11, 12, 13, 14, 15];
  const lanesByPart = new Map<number, Set<string>>();
  for (const event of events) {
    const laneId = event.playbackLaneId ?? `part:${event.partIndex}`;
    const lanes = lanesByPart.get(event.partIndex) ?? new Set<string>();
    lanes.add(laneId);
    lanesByPart.set(event.partIndex, lanes);
  }

  const channelByLane = new Map<string, number>();
  const diagnostics: TimelineDiagnostic[] = [];
  let melodicIndex = 0;
  for (const [partIndex, laneSet] of [...lanesByPart].sort(([left], [right]) => left - right)) {
    const laneIds = [...laneSet].sort();
    const percussion = !!score.parts[partIndex]?.kit && Object.keys(score.parts[partIndex]!.kit!).length > 0;
    if (percussion) {
      for (const laneId of laneIds) channelByLane.set(laneId, GM_DRUM_CHANNEL);
      if (laneIds.length > 1) {
        diagnostics.push({
          code: "percussion-lane-collapse",
          message: `Physical MIDI collapses ${laneIds.length} scoped percussion lanes in part ${partIndex} onto channel 10.`,
          playbackLaneIds: laneIds,
        });
      }
      continue;
    }
    for (const laneId of laneIds) {
      if (melodicIndex < melodicChannels.length) {
        channelByLane.set(laneId, melodicChannels[melodicIndex++]!);
      } else {
        channelByLane.set(laneId, melodicChannels[melodicIndex++ % melodicChannels.length]!);
        diagnostics.push({
          code: "midi-channel-capacity",
          message: `Physical MIDI channel capacity exceeded; lane ${laneId} must share a channel.`,
          playbackLaneIds: [laneId],
        });
      }
    }
  }

  for (const event of events) {
    event.channel = channelByLane.get(event.playbackLaneId ?? `part:${event.partIndex}`) ?? event.channel;
  }
  return diagnostics;
}

// ═══════════════════════════════════════════
// Sequence processing
// ═══════════════════════════════════════════

/**
 * Allocate a MIDI channel per part, sending percussion parts to
 * `GM_DRUM_CHANNEL` and round-robining the rest across the remaining
 * 15 channels while skipping channel 9 (reserved for GM drums).
 */
function allocatePartChannels(parts: readonly Score["parts"][number][]): number[] {
  const MIDI_CHANNELS = 16;
  const channels: number[] = [];
  let melodicCounter = 0;
  for (const part of parts) {
    const isPerc = !!part.kit && Object.keys(part.kit).length > 0;
    if (isPerc) {
      channels.push(GM_DRUM_CHANNEL);
    } else {
      while (melodicCounter % MIDI_CHANNELS === GM_DRUM_CHANNEL) melodicCounter++;
      channels.push(melodicCounter % MIDI_CHANNELS);
      melodicCounter++;
    }
  }
  return channels;
}

/**
 * Build the `kit-component-id → MIDI note` map for a percussion part.
 * Returns undefined for non-percussion parts.
 */
function buildKitMidiMap(score: Score, part: Score["parts"][number]): ReadonlyMap<string, number> | undefined {
  if (!part.kit || Object.keys(part.kit).length === 0) return undefined;
  const map = new Map<string, number>();
  const sounds = score.global.sounds ?? {};
  for (const [id, comp] of Object.entries(part.kit)) {
    const sound = comp.sound ? sounds[comp.sound] : undefined;
    if (sound && typeof sound.midiNumber === "number") {
      map.set(id, sound.midiNumber);
    }
  }
  return map;
}

/**
 * Build the `kit-component-id → drum-kit program` override map. Only components
 * carrying a `drumKit` vendor field appear; their hits play on a dedicated drum
 * channel loaded with that GS kit program (e.g. a Tam-tam borrowed from the
 * Ethnic kit). Returns undefined when no component overrides its kit.
 */
function buildKitAltProgramMap(part: Score["parts"][number]): ReadonlyMap<string, number> | undefined {
  if (!part.kit) return undefined;
  let map: Map<string, number> | undefined;
  for (const [id, comp] of Object.entries(part.kit)) {
    if (typeof comp.drumKit === "number") {
      (map ??= new Map()).set(id, comp.drumKit);
    }
  }
  return map;
}

/** Timing bundle threaded into `processPart` (keeps the param count in check). */
interface TimelineTiming {
  rhythm: RhythmProgram;
  readonly tempoMap: readonly TempoMapEntry[];
  readonly measureStartTimes: readonly number[];
  readonly model: TempoModel;
  readonly measureStartBeats: readonly number[];
  readonly playedSpans?: readonly PlayedMeasureSpan[];
  readonly crossJumpContinuations: Map<number, MidiEvent[]>;
}

function retainCrossJumpNoteOffs(
  pending: Map<string, MidiEvent>,
  targets: TiePlaybackTargets,
  continuing: ReadonlySet<string>,
  cutTime: number,
  continued: MidiEvent[],
  out: MidiEvent[],
): void {
  for (const [key, noteOff] of pending) {
    if (continuing.has(key) && noteOff.time >= cutTime - 1e-7) {
      continued.push(noteOff);
      continue;
    }
    noteOff.time = Math.min(noteOff.time, cutTime);
    out.push(noteOff);
    pending.delete(key);
    targets.delete(key);
  }
}

function partInstrumentLookup(part: Score["parts"][number]): {
  instruments: Map<string, Score["parts"][number]>;
  instrumentChanges: ReturnType<typeof listInstrumentChanges>;
} {
  return {
    instruments: new Map(playbackInstruments(part).map(({ key, part: instrumentPart }) => [key, instrumentPart])),
    instrumentChanges: listInstrumentChanges(part),
  };
}

/**
 * Generate every MIDI event for a single part, appending to `allEvents`.
 * Extracted from generateTimeline so neither function exceeds the
 * complexity / statement budget.
 */
function processPart(
  score: Score,
  partIdx: number,
  options: TimelineOptions | undefined,
  partChannels: readonly number[],
  timing: TimelineTiming,
  measureOrder: readonly number[],
  globalMeasures: readonly GlobalMeasure[],
  holdSchedule: HoldSchedule,
  impliedDynamics: readonly ImpliedSectionDynamicAnchor[],
  allEvents: MidiEvent[],
): void {
  const { tempoMap, measureStartTimes, model, measureStartBeats } = timing;
  const part = score.parts[partIdx]!;
  const channel = partChannels[partIdx]!;
  const gmProgram = options?.partPrograms?.[partIdx] ?? -1;
  const kitMidiMap = buildKitMidiMap(score, part);
  const kitAltProgramMap = buildKitAltProgramMap(part);
  const pendingTieTargets: TiePlaybackTargets = new Map();
  const pendingTieOffs = new Map<string, MidiEvent>();
  const legatoOutIds = collectPartLegatoOut(part);
  const pendingLegato = new Map<string, MidiEvent[]>();

  // Staff-local synchronous meters (`_x.viritura.staffMeters`), resolved once
  // per part against the (unexpanded) measure order so repeat/jump expansion
  // in `measureOrder` doesn't need to recompute inherited state.
  const staffMeterTable = resolvePartStaffMeterTable(part, globalMeasures);

  // Coupled dynamics: a single source of truth for velocity (sampled per note)
  // and CC11 (emitted up front so it spans note boundaries for held-note shaping).
  const dynamicProgram = compileDynamicProgram(
    part,
    partIdx,
    measureOrder,
    measureStartBeats,
    model,
    globalMeasures,
    gmProgram,
    impliedDynamics,
    staffMeterTable,
    timing.playedSpans,
  );
  for (const lane of dynamicProgram.lanes.values()) {
    emitDynamicsCc11(lane.envelope, partIdx, channel, allEvents, lane.id);
  }

  // Persistent pizz/arco + con sord. keyswitch state.
  let techniqueState: TechniqueState = { program: gmProgram, muted: false, instrumentKey: "initial" };
  const { instruments, instrumentChanges } = partInstrumentLookup(part);
  const programForInstrument = (key: string): number =>
    key === "initial"
      ? gmProgram
      : (options?.instrumentPrograms?.get(partIdx)?.get(key) ?? instruments.get(key)?._x?.viritura?.midiProgram ?? -1);

  for (let expandedIdx = 0; expandedIdx < measureOrder.length; expandedIdx++) {
    const origMeasureIdx = measureOrder[expandedIdx]!;
    const partMeasure = part.measures[origMeasureIdx];
    if (
      expandedIdx > 0 &&
      timing.playedSpans &&
      !playedSpansContinue(timing.playedSpans[expandedIdx - 1]!, timing.playedSpans[expandedIdx])
    ) {
      const continuing = crossJumpContinuationKeys(
        pendingTieTargets,
        partMeasure,
        timing.playedSpans[expandedIdx]!.startBeat,
        partIdx,
        (staff) => staffMeterRatioAt(staffMeterTable, origMeasureIdx, staff),
      );
      const cutTime = model.timeAtBeat(
        measureStartBeats[expandedIdx - 1]! + timing.playedSpans[expandedIdx - 1]!.endBeat,
      );
      const continued = timing.crossJumpContinuations.get(expandedIdx) ?? [];
      retainCrossJumpNoteOffs(pendingTieOffs, pendingTieTargets, continuing, cutTime, continued, allEvents);
      timing.crossJumpContinuations.set(expandedIdx, continued);
      allEvents.push(...Array.from(pendingLegato.values()).flat());
      pendingLegato.clear();
    }
    if (!partMeasure) continue;

    const measureStartTime = measureStartTimes[expandedIdx]!;
    const measureStartBeat = measureStartBeats[expandedIdx]!;
    const instrumentKey = playbackInstrumentKeyAt(part, origMeasureIdx, 0, instrumentChanges);
    const activeProgram = programForInstrument(instrumentKey);
    const bowCapable = ARCO_CAPABLE_PROGRAMS.has(activeProgram);
    const muteFamily = muteFamilyForProgram(activeProgram);
    const techniqueEnabled = bowCapable || muteFamily !== null;
    if (instrumentKey !== techniqueState.instrumentKey) {
      techniqueState = { program: activeProgram, muted: false, instrumentKey };
    }
    const activeTime = resolveActiveTime(globalMeasures, origMeasureIdx);
    const activeKeyFifths = resolveActiveKeyFifths(globalMeasures, origMeasureIdx);

    // Fermata/caesura holds for this measure shift later events within it.
    const measureHolds = holdSchedule[expandedIdx] ?? [];
    const measureSpq = model.spbAtBeat(measureStartBeat);
    const fermataGroups = measureHolds.filter((h) => h.kind === "fermata");

    const ctx: PartCtx = {
      humanizeTiming: options?.humanizeTiming !== false,
      playedSpan: timing.playedSpans?.[expandedIdx],
      graceBoundaryBeat:
        timing.playedSpans &&
        (expandedIdx === 0 ||
          !playedSpansContinue(timing.playedSpans[expandedIdx - 1]!, timing.playedSpans[expandedIdx]))
          ? timing.playedSpans[expandedIdx]!.startBeat
          : undefined,
      tempoMap,
      model,
      measureStartBeat,
      partIndex: partIdx,
      channel,
      pendingTieTargets,
      pendingTieOffs,
      legatoOutIds,
      pendingLegato,
      voiceKey: "",
      out: allEvents,
      gmProgram: activeProgram,
      instrumentAtBeatOffset:
        instruments.size > 1
          ? (offset) => {
              const key = playbackInstrumentKeyAt(part, origMeasureIdx, offset, instrumentChanges);
              return { key, program: programForInstrument(key) };
            }
          : undefined,
      timeSig: activeTime,
      staffMeterRatio: 1,
      keyFifths: activeKeyFifths,
      kitMidiMap,
      kitAltProgramMap,
      dynamicsEnvelope: dynamicProgram.lanes.values().next().value!.envelope,
      playbackLaneId: dynamicProgram.lanes.values().next().value!.id,
      dynamicProgram,
      sequenceStaff: 1,
      sequenceVoice: "sequence:0",
      measureSpq,
      fermataGroups,
    };

    if (techniqueEnabled || instruments.size > 1) {
      techniqueState = applyMeasureTechniques(
        partMeasure.expressions?.filter((expression) =>
          beatInPlayedSpan(
            fractionToBeats(expression.position.fraction) *
              staffMeterRatioAt(staffMeterTable, origMeasureIdx, expression.staff),
            timing.playedSpans?.[expandedIdx],
          ),
        ),
        ctx,
        techniqueState,
        {
          bow: bowCapable,
          mute: muteFamily,
        },
        (staff) => staffMeterRatioAt(staffMeterTable, origMeasureIdx, staff),
      );
    }

    partMeasure.sequences.forEach((seq, seqIdx) => {
      // Per-voice identity for tie/legato pairing: the MNX voice id when present
      // (stable across measures so ties cross bar lines), else the sequence slot.
      ctx.voiceKey = seq.voice ?? `v${seqIdx}`;
      const lane = laneForSequence(dynamicProgram, partIdx, seq, seqIdx);
      ctx.sequenceStaff = seq.staff ?? 1;
      ctx.sequenceVoice = lane.voice;
      ctx.dynamicsEnvelope = lane.envelope;
      ctx.playbackLaneId = lane.id;
      const effectiveStaffMeter = staffMeterTable[origMeasureIdx]?.get(ctx.sequenceStaff);
      ctx.timeSig = effectiveStaffMeter ? effectiveStaffMeter.timeSignature : activeTime;
      ctx.staffMeterRatio = staffMeterRatioAt(staffMeterTable, origMeasureIdx, ctx.sequenceStaff);
      ctx.rhythm = timing.rhythm.sequences.get(seq);
      const firstNewEvent = allEvents.length;
      processSequence(ctx, seq, measureStartTime, measureHolds, measureSpq);
      stampPlaybackLane(allEvents, firstNewEvent, lane.id);
      stampPendingLane(ctx, lane.id);
    });
  }

  // Flush any remaining pending tie noteOffs
  for (const noteOff of pendingTieOffs.values()) {
    allEvents.push(noteOff);
  }

  // Flush deferred legato noteOffs left open at the end of the part, per voice (a
  // slur that runs to the final note with no following onset to overlap).
  flushAllLegato(pendingLegato, allEvents);
}

function stampPlaybackLane(events: MidiEvent[], startIndex: number, laneId: string): void {
  for (let i = startIndex; i < events.length; i++) events[i]!.playbackLaneId ??= laneId;
}

function stampPendingLane(ctx: PartCtx, laneId: string): void {
  for (const event of ctx.pendingTieOffs.values()) event.playbackLaneId ??= laneId;
  for (const events of ctx.pendingLegato.values()) {
    for (const event of events) event.playbackLaneId ??= laneId;
  }
}

/** Absolute time (s) of a measure-relative beat, via the continuous model. */
function eventTime(ctx: PartCtx, beatOffset: number): number {
  return ctx.model.timeAtBeat(ctx.measureStartBeat + beatOffset * ctx.staffMeterRatio);
}

/** Seconds spanned by `beats` starting at a measure-relative beat. */
function eventSeconds(ctx: PartCtx, beatOffset: number, beats: number): number {
  return ctx.model.secondsForBeats(
    ctx.measureStartBeat + beatOffset * ctx.staffMeterRatio,
    beats * ctx.staffMeterRatio,
  );
}

/** Sample the part's coupled dynamic velocity (the noteOn level) at a measure beat. */
function dynamicVelocityAt(ctx: PartCtx, measureStartTime: number, beatOffset: number): number {
  void measureStartTime;
  return noteVelocityAt(ctx.dynamicsEnvelope, eventTime(ctx, beatOffset));
}

/** Run one note event against its effective staff/voice dynamics lane and tag
 *  every emitted or deferred MIDI event with that lane identity. */
function processScopedNoteEvent(
  ctx: PartCtx,
  event: NoteEvent,
  measureStartTime: number,
  beatOffset: number,
  tupletRatio: number,
): number {
  const previousEnvelope = ctx.dynamicsEnvelope;
  const previousLaneId = ctx.playbackLaneId;
  const lane = laneForScope(ctx.dynamicProgram, ctx.partIndex, event.staff ?? ctx.sequenceStaff, ctx.sequenceVoice);
  ctx.dynamicsEnvelope = lane.envelope;
  ctx.playbackLaneId = lane.id;
  const firstNewEvent = ctx.out.length;
  const beats = processNoteEvent(
    ctx,
    event,
    measureStartTime,
    beatOffset,
    dynamicVelocityAt(
      ctx,
      measureStartTime,
      realizeRhythmEvent(ctx.rhythm, event, beatOffset, durationBeats(event.duration) * tupletRatio, ctx.playedSpan)
        .start,
    ),
    tupletRatio,
  );
  stampPlaybackLane(ctx.out, firstNewEvent, lane.id);
  stampPendingLane(ctx, lane.id);
  ctx.dynamicsEnvelope = previousEnvelope;
  ctx.playbackLaneId = previousLaneId;
  return beats;
}

/**
 * Process a single sequence (voice), appending events to `ctx.out`.
 *
 * Fermata/caesura time insertions are baked into the continuous tempo model, so
 * every event's absolute time (`eventTime`) already reflects holds at any
 * nesting depth — no per-item offset bookkeeping is needed here.
 */
function processSequence(
  ctx: PartCtx,
  seq: Sequence,
  measureStartTime: number,
  measureHolds: readonly MeasureHold[],
  spq: number,
): void {
  void measureHolds;
  void spq;
  if (seq.fullMeasure) return;

  let beatCursor = 0;
  for (const item of seq.content) {
    beatCursor += processContentItem(ctx, item, measureStartTime, beatCursor, 1.0);
  }
}

/**
 * Process a single content item. Returns the number of beats consumed.
 *
 * The noteOn velocity (dynamic level) is sampled from the coupled dynamics
 * envelope at each event's onset, so it is position-aware within the measure.
 */
function processContentItem(
  ctx: PartCtx,
  item: SequenceContent,
  measureStartTime: number,
  beatOffset: number,
  tupletRatio: number,
): number {
  switch (item.type) {
    case "event":
      return processScopedNoteEvent(ctx, item, measureStartTime, beatOffset, tupletRatio);

    case "tuplet":
      return processTuplet(ctx, item, measureStartTime, beatOffset, tupletRatio);

    case "grace":
      return processGrace(ctx, item, measureStartTime, beatOffset, tupletRatio);

    case "space":
      // Space: advance time without emitting events
      // duration is [numerator, denominator] as a fraction of a whole note
      return (item.duration[0] / item.duration[1]) * 4 * tupletRatio;

    case "tremolo":
      return processTremolo(ctx, item, measureStartTime, beatOffset, tupletRatio);

    default:
      return 0;
  }
}

/**
 * Resolve a note's sounding duration and articulation gap scale.
 *
 * The tempo model includes holds strictly inside a note's span. Extend
 * projected carriers through the final driver-end insertion too, which a
 * natural release endpoint excludes. Local fermatas never affect timing.
 */
function resolveFermataDuration(
  ctx: PartCtx,
  event: NoteEvent,
  naturalDurationSec: number,
  beatOffset: number,
  soundingBeatOffset = beatOffset,
  notatedBeats = durationBeats(event.duration),
): { durationSec: number; durationScale: number; held: boolean } {
  if (ctx.fermataGroups.length > 0) {
    // Hold groups are expressed on the shared global axis. Convert this
    // staff's written onset before matching it to its ensemble group.
    const globalBeatOffset = beatOffset * ctx.staffMeterRatio;
    const globalEnd = globalBeatOffset + notatedBeats * ctx.staffMeterRatio;
    const resumeBeat = fermataResumeBeat(ctx.fermataGroups, globalBeatOffset, globalEnd);
    if (resumeBeat !== undefined) {
      const startTime = eventTime(ctx, soundingBeatOffset);
      const resumeTime = ctx.model.timeAtBeat(ctx.measureStartBeat + resumeBeat);
      return { durationSec: Math.max(naturalDurationSec, resumeTime - startTime), durationScale: 1, held: true };
    }
  }
  return { durationSec: naturalDurationSec, durationScale: articulationDurationScale(event.markings), held: false };
}

/** Whether this event is interior to a slur span (legato-connected to the next note). */
function isInteriorSlurNote(ctx: PartCtx, event: NoteEvent): boolean {
  return event.id !== undefined && ctx.legatoOutIds.has(event.id);
}

/**
 * Dispatch an event to a special playback mode (percussion roll, pitched
 * tremolo, or trill). Returns the consumed beats when one handled the event, or
 * `null` to fall through to the plain note path.
 *
 * Order matters: the percussion-roll branch runs before the pitched-tremolo
 * branch because the latter only subdivides `event.notes` and would silently
 * drop a kit-note roll (kit hits live in `event.kitNotes`).
 */
function tryProcessSpecialEvent(
  ctx: PartCtx,
  event: NoteEvent,
  measureStartTime: number,
  beatOffset: number,
  baseVelocity: number,
  beats: number,
): number | null {
  // Percussion roll: a tremolo on a kit-note sustains a single roll note for
  // the full duration instead of repeated hits (the percussion analog of the
  // 3-slash string tremolo → Tremolo Strings swap).
  if (ctx.kitMidiMap && event.markings?.tremolo && (event.kitNotes?.length ?? 0) > 0) {
    return processKitRoll(ctx, event, measureStartTime, beatOffset, baseVelocity, beats);
  }

  // Single-note pitched tremolo: subdivide into rapid repeated notes.
  const tremoloMarks = event.markings?.tremolo?.marks;
  if (tremoloMarks && tremoloMarks >= 1 && tremoloMarks <= 3) {
    return processSingleNoteTremolo(ctx, event, measureStartTime, beatOffset, baseVelocity, beats, tremoloMarks);
  }

  // Trill: alternate the principal with its diatonic upper auxiliary. Falls
  // through (returns null) if the duration is too short to trill.
  if (event.markings?.trill && tryProcessTrill(ctx, event, measureStartTime, beatOffset, baseVelocity, beats)) {
    return beats;
  }

  return null;
}

/**
 * Process a NoteEvent — emit noteOn/noteOff pairs for each note.
 * Handles ties by deferring noteOff and suppressing noteOn for tied-to notes.
 * Handles single-note tremolos by subdividing into rapid repeated notes.
 */
function processNoteEvent(
  ctx: PartCtx,
  writtenEvent: NoteEvent,
  measureStartTime: number,
  beatOffset: number,
  baseVelocity: number,
  tupletRatio: number,
): number {
  const event = withSoundingNotes(writtenEvent);
  ctx.gmProgram = ctx.instrumentAtBeatOffset?.(beatOffset * ctx.staffMeterRatio).program ?? ctx.gmProgram;
  const { partIndex, channel, out, timeSig, kitMidiMap, kitAltProgramMap } = ctx;
  const beats = durationBeats(event.duration) * tupletRatio;
  if (!beatInPlayedSpan(beatOffset * ctx.staffMeterRatio, ctx.playedSpan)) return beats;

  if (isRest(event)) {
    // A slur never bridges a rest: release this voice's deferred legato note at
    // its natural time rather than overlapping into the silence.
    flushVoiceLegato(ctx.pendingLegato, ctx.voiceKey, ctx.out);
    return beats;
  }
  const realized = realizeRhythmEvent(ctx.rhythm, event, beatOffset, beats, ctx.playedSpan);
  const startTime = eventTime(ctx, realized.start);
  const naturalDurationSec = eventSeconds(ctx, realized.start, realized.beats);

  // Resolve any deferred legato noteOffs from the previous note against this
  // note's onset (the "next" note from their perspective). Done up front so it
  // also covers the tremolo/trill branches below, which return early.
  resolveVoiceLegato({
    map: ctx.pendingLegato,
    voiceKey: ctx.voiceKey,
    out: ctx.out,
    model: ctx.model,
    measureStartBeat: ctx.measureStartBeat,
    partIndex: ctx.partIndex,
    measureStartTime,
    beatOffset,
    beats,
    notes: event.notes ?? [],
    soundingOnset: startTime,
    soundingDuration: naturalDurationSec,
    humanizeTiming: ctx.humanizeTiming,
  });

  // Special playback modes (percussion roll / pitched tremolo / trill) handle
  // the event themselves and short-circuit the plain note path below.
  const specialBeats = tryProcessSpecialEvent(ctx, event, measureStartTime, beatOffset, baseVelocity, beats);
  if (specialBeats !== null) return specialBeats;

  const timingOffset = ctx.humanizeTiming ? timingHumanize(measureStartTime, beatOffset, partIndex) : 0;
  // A fermata holds the note in place (see resolveFermataDuration); otherwise
  // normal articulation scaling applies.
  const {
    durationSec,
    durationScale,
    held: fermataHeld,
  } = resolveFermataDuration(ctx, event, naturalDurationSec, beatOffset, realized.start, beats);
  const velocity = Math.min(
    127,
    Math.max(
      1,
      applyArticulationVelocity(baseVelocity, event.markings) +
        metricAccentOffset(beatOffset, timeSig) +
        velocityHumanize(measureStartTime, beatOffset),
    ),
  );

  // Interior slur note: defer its release so it overlaps the next note (legato).
  // A fermata-held note is exempt: it must ring through its hold rather than be
  // pinned to the next note's onset by the legato resolver (which would discard
  // the fermata extension and release the note at its natural end).
  const legatoOut = !fermataHeld && isInteriorSlurNote(ctx, event);

  for (const [noteIndex, note] of (event.notes ?? []).entries()) {
    // Pitches in the Viritura model are stored as concert (sounding) pitch.
    // The part's transposition is rendering metadata only — no adjustment needed.
    const midiNote = noteToMidi(note);
    if (midiNote < 0 || midiNote > 127) continue;

    const key = tiePlaybackKey(midiNote, partIndex, ctx.voiceKey);
    const isTiedTo = tieContinuesTo(ctx.pendingTieTargets, key, note) && ctx.pendingTieOffs.has(key);
    const hasTieOut = note.ties?.some((t) => t.lv !== true && t.target) ?? false;

    if (isTiedTo) {
      extendOrFinalizeTie(ctx, midiNote, startTime, durationSec, durationScale, hasTieOut);
    } else {
      const previous = ctx.pendingTieOffs.get(key);
      if (previous) {
        out.push(previous);
        ctx.pendingTieOffs.delete(key);
      }
      emitFreshNote(
        ctx,
        midiNote,
        startTime,
        timingOffset,
        durationSec,
        durationScale,
        velocity,
        hasTieOut,
        legatoOut,
        {
          scoreBeat: ctx.measureStartBeat + beatOffset * ctx.staffMeterRatio,
          scoreDurationBeats: beats * ctx.staffMeterRatio,
          scoreEventId: event.id,
          scoreNoteIndex: noteIndex,
        },
      );
    }
    recordTieTargets(ctx.pendingTieTargets, key, note);
  }

  // Kit notes (MNX `kitNotes`): always on the GM drum channel.
  if (kitMidiMap) {
    const jitteredStart = Math.max(0, startTime + timingOffset);
    for (const kn of event.kitNotes ?? []) {
      const midiNote = kitNoteToMidi(kn, kitMidiMap);
      if (midiNote < 0 || midiNote > 127) continue;
      // A component may borrow a sound from another GS kit (e.g. Tam-tam from
      // the Ethnic kit); that routes the hit to a dedicated alt drum channel.
      const drumKitProgram = kitAltProgramMap?.get(kn.kitComponent);
      out.push({
        type: "noteOn",
        time: jitteredStart,
        nominalTime: startTime,
        midiNote,
        velocity,
        partIndex,
        channel,
        drumKitProgram,
        scoreBeat: ctx.measureStartBeat + beatOffset * ctx.staffMeterRatio,
        scoreDurationBeats: beats * ctx.staffMeterRatio,
        scoreEventId: event.id,
      });
      out.push({
        type: "noteOff",
        time: jitteredStart + durationSec * durationScale,
        onsetNominalTime: startTime,
        midiNote,
        velocity: 0,
        partIndex,
        channel,
        drumKitProgram,
        ...(ctx.instrumentAtBeatOffset ? { scoreBeat: ctx.measureStartBeat + beatOffset * ctx.staffMeterRatio } : {}),
      });
    }
  }

  return beats;
}

/**
 * Tie-target branch of processNoteEvent: this note continues from a tie, so
 * suppress its noteOn and either extend the pending noteOff (if the chain
 * keeps going) or finalize it with articulation scaling.
 */
function extendOrFinalizeTie(
  ctx: PartCtx,
  midiNote: number,
  startTime: number,
  durationSec: number,
  durationScale: number,
  hasTieOut: boolean,
): void {
  const { partIndex, channel, pendingTieOffs, out } = ctx;
  const tieKey = tiePlaybackKey(midiNote, partIndex, ctx.voiceKey);
  const pending = pendingTieOffs.get(tieKey);
  if (pending) {
    if (hasTieOut) {
      // Chain continues: extend the pending noteOff further
      pending.time = startTime + durationSec;
    } else {
      // Chain ends: emit the noteOff now with articulation scaling
      pending.time = startTime + durationSec * durationScale;
      out.push(pending);
      pendingTieOffs.delete(tieKey);
    }
  }
  // Register outgoing tie if chain continues
  if (hasTieOut && !pendingTieOffs.has(tieKey)) {
    pendingTieOffs.set(tieKey, {
      type: "noteOff",
      time: startTime + durationSec,
      onsetNominalTime: startTime,
      midiNote,
      velocity: 0,
      partIndex,
      channel,
    });
  }
}

/**
 * Fresh-note branch of processNoteEvent: emit a noteOn with timing jitter
 * for humanization, then either defer the noteOff (if a tie chain starts
 * here) or emit it inline with articulation scaling.
 */
interface ScoreNoteMetadata {
  scoreBeat: number;
  scoreDurationBeats: number;
  scoreEventId?: string;
  scoreNoteIndex: number;
}

function emitFreshNote(
  ctx: PartCtx,
  midiNote: number,
  startTime: number,
  timingOffset: number,
  durationSec: number,
  durationScale: number,
  velocity: number,
  hasTieOut: boolean,
  legatoOut: boolean,
  metadata: ScoreNoteMetadata,
): void {
  const { partIndex, channel, pendingTieOffs, out } = ctx;
  // Clamp to 0 so early notes don't get negative times.
  const jitteredStart = Math.max(0, startTime + timingOffset);
  out.push({
    type: "noteOn",
    time: jitteredStart,
    nominalTime: startTime,
    midiNote,
    velocity,
    partIndex,
    channel,
    ...metadata,
  });

  if (hasTieOut) {
    // Start of a tie chain — defer noteOff (no jitter on ties).
    const tieKey = tiePlaybackKey(midiNote, partIndex, ctx.voiceKey);
    pendingTieOffs.set(tieKey, {
      type: "noteOff",
      time: startTime + durationSec,
      onsetNominalTime: startTime,
      midiNote,
      velocity: 0,
      partIndex,
      channel,
      ...(ctx.instrumentAtBeatOffset ? metadata : {}),
    });
  } else {
    // Standalone or interior-slur note. Build the noteOff at its natural
    // (articulated) release; an interior-slur note is deferred so resolveLegato
    // can later push the release past the next onset (legato overlap).
    const off: MidiEvent = {
      type: "noteOff",
      time: jitteredStart + durationSec * durationScale,
      onsetNominalTime: startTime,
      midiNote,
      velocity: 0,
      partIndex,
      channel,
      ...(ctx.instrumentAtBeatOffset ? metadata : {}),
    };
    if (legatoOut) pushVoiceLegato(ctx.pendingLegato, ctx.voiceKey, off);
    else out.push(off);
  }
}

// ═══════════════════════════════════════════
// Single-note tremolo
// ═══════════════════════════════════════════

/** Beats per subdivision for each tremolo slash count. */
const TREMOLO_SUBDIV_BEATS: Record<number, number> = {
  1: 0.5, // 8th notes
  2: 0.25, // 16th notes
  3: 0.125, // 32nd notes
};

/** GM solo string programs (40–43). */
const STRING_SOLO_RANGE_LO = 40;
const STRING_SOLO_RANGE_HI = 43;
/** GM program 44 — Tremolo Strings. */
const GM_TREMOLO_STRINGS = 44;

/**
 * Sustained "roll" sample for a base drum MIDI note. A tremolo (roll) on a
 * kit-note plays this single sustained note instead of repeated hits — the
 * percussion analog of the 3-slash string tremolo → Tremolo Strings swap.
 * Keyed by the kit-component's resolved GM percussion note. Drums without an
 * entry simply sustain their own sound (e.g. a suspended-cymbal roll).
 *
 * 38 (Acoustic Snare) → 25 (Snare Roll): present in the GS Standard and
 * Orchestra kits this app loads from Shan-SGM-Pro-15.sf2.
 */
const KIT_ROLL_MIDI: Record<number, number> = {
  38: 25, // Acoustic Snare → Snare Roll
};

/**
 * Process a percussion roll — a tremolo marking on a kit-note event. Emits one
 * sustained note per kit-note spanning the full written duration (no
 * subdivision), swapping to a dedicated roll sample when one exists
 * ({@link KIT_ROLL_MIDI}). This keeps a notated roll as a single long note that
 * triggers the roll/sustain sample rather than a machine-gun of repeated hits.
 */
function processKitRoll(
  ctx: PartCtx,
  event: NoteEvent,
  measureStartTime: number,
  beatOffset: number,
  baseVelocity: number,
  beats: number,
): number {
  const { partIndex, channel, out, kitMidiMap, kitAltProgramMap, timeSig } = ctx;
  if (!kitMidiMap) return beats;

  const startTime = eventTime(ctx, beatOffset);
  const timingOffset = ctx.humanizeTiming ? timingHumanize(measureStartTime, beatOffset, partIndex) : 0;
  const jitteredStart = Math.max(0, startTime + timingOffset);
  const durationSec = eventSeconds(ctx, beatOffset, beats);
  const velocity = Math.min(
    127,
    Math.max(
      1,
      applyArticulationVelocity(baseVelocity, event.markings) +
        metricAccentOffset(beatOffset, timeSig) +
        velocityHumanize(measureStartTime, beatOffset),
    ),
  );

  for (const kn of event.kitNotes ?? []) {
    const baseMidi = kitNoteToMidi(kn, kitMidiMap);
    if (baseMidi < 0 || baseMidi > 127) continue;
    const midiNote = KIT_ROLL_MIDI[baseMidi] ?? baseMidi;
    const drumKitProgram = kitAltProgramMap?.get(kn.kitComponent);
    out.push({
      type: "noteOn",
      time: jitteredStart,
      nominalTime: startTime,
      midiNote,
      velocity,
      partIndex,
      channel,
      drumKitProgram,
      scoreBeat: ctx.measureStartBeat + beatOffset * ctx.staffMeterRatio,
      scoreDurationBeats: beats * ctx.staffMeterRatio,
      scoreEventId: event.id,
    });
    out.push({
      type: "noteOff",
      time: jitteredStart + durationSec,
      onsetNominalTime: startTime,
      midiNote,
      velocity: 0,
      partIndex,
      channel,
      drumKitProgram,
      ...(ctx.instrumentAtBeatOffset ? { scoreBeat: ctx.measureStartBeat + beatOffset * ctx.staffMeterRatio } : {}),
    });
  }

  return beats;
}

/**
 * Process a single-note tremolo — subdivide one note into rapid repeated notes.
 *
 * - 1 slash: subdivide into 8th notes
 * - 2 slashes: subdivide into 16th notes
 * - 3 slashes on string instruments (GM 40–43): use GM 45 Tremolo Strings sound
 * - 3 slashes on other instruments: subdivide into 32nd notes
 */
function processSingleNoteTremolo(
  ctx: PartCtx,
  event: NoteEvent,
  measureStartTime: number,
  beatOffset: number,
  baseVelocity: number,
  totalBeats: number,
  marks: number,
): number {
  const { partIndex, channel, out, gmProgram, timeSig } = ctx;
  const velocity = Math.min(
    127,
    Math.max(
      1,
      applyArticulationVelocity(baseVelocity, event.markings) +
        metricAccentOffset(beatOffset, timeSig) +
        velocityHumanize(measureStartTime, beatOffset),
    ),
  );
  const notes = event.notes ?? [];

  // 3-slash tremolo on solo strings: use Tremolo Strings GM patch
  if (marks === 3 && gmProgram >= STRING_SOLO_RANGE_LO && gmProgram <= STRING_SOLO_RANGE_HI) {
    const startTime = eventTime(ctx, beatOffset);
    const tremTimingOffset = ctx.humanizeTiming ? timingHumanize(measureStartTime, beatOffset, partIndex) : 0;
    const jitteredTremStart = Math.max(0, startTime + tremTimingOffset);
    const durationSec = eventSeconds(ctx, beatOffset, totalBeats);

    // Program change → Tremolo Strings
    out.push({
      type: "programChange",
      time: jitteredTremStart - 0.001, // slightly before the note
      midiNote: 0,
      velocity: 0,
      partIndex,
      channel,
      program: GM_TREMOLO_STRINGS,
    });

    for (const note of notes) {
      const midiNote = noteToMidi(note);
      if (midiNote < 0 || midiNote > 127) continue;
      out.push({
        type: "noteOn",
        time: jitteredTremStart,
        nominalTime: startTime,
        midiNote,
        velocity,
        partIndex,
        channel,
        scoreBeat: ctx.measureStartBeat + beatOffset * ctx.staffMeterRatio,
        scoreDurationBeats: totalBeats * ctx.staffMeterRatio,
        scoreEventId: event.id,
      });
      out.push({
        type: "noteOff",
        time: jitteredTremStart + durationSec,
        onsetNominalTime: startTime,
        midiNote,
        velocity: 0,
        partIndex,
        channel,
        ...(ctx.instrumentAtBeatOffset ? { scoreBeat: ctx.measureStartBeat + beatOffset * ctx.staffMeterRatio } : {}),
      });
    }

    // Program change → restore original sound
    out.push({
      type: "programChange",
      time: startTime + durationSec + 0.001,
      midiNote: 0,
      velocity: 0,
      partIndex,
      channel,
      program: gmProgram,
    });

    return totalBeats;
  }

  // Measured tremolo: subdivide into repeated notes
  const subdivBeats = TREMOLO_SUBDIV_BEATS[marks] ?? 0.125;
  const numSubdivisions = Math.max(1, Math.round(totalBeats / subdivBeats));
  const actualSubdivBeats = totalBeats / numSubdivisions;

  for (let s = 0; s < numSubdivisions; s++) {
    const subBeatOffset = beatOffset + s * actualSubdivBeats;
    const subStartTime = eventTime(ctx, subBeatOffset);
    const subTimingOffset = ctx.humanizeTiming ? timingHumanize(measureStartTime, subBeatOffset, partIndex) : 0;
    const jitteredSubStart = Math.max(0, subStartTime + subTimingOffset);
    const subDurationSec = eventSeconds(ctx, subBeatOffset, actualSubdivBeats);

    for (const note of notes) {
      const midiNote = noteToMidi(note);
      if (midiNote < 0 || midiNote > 127) continue;
      out.push({
        type: "noteOn",
        time: jitteredSubStart,
        nominalTime: subStartTime,
        midiNote,
        velocity,
        partIndex,
        channel,
        scoreBeat: ctx.measureStartBeat + subBeatOffset * ctx.staffMeterRatio,
        scoreDurationBeats: actualSubdivBeats * ctx.staffMeterRatio,
        scoreEventId: event.id,
      });
      out.push({
        type: "noteOff",
        time: jitteredSubStart + subDurationSec * 0.9,
        onsetNominalTime: subStartTime,
        midiNote,
        velocity: 0,
        partIndex,
        channel,
        ...(ctx.instrumentAtBeatOffset
          ? { scoreBeat: ctx.measureStartBeat + subBeatOffset * ctx.staffMeterRatio }
          : {}),
      });
    }
  }

  return totalBeats;
}

// ═══════════════════════════════════════════
// Trill
// ═══════════════════════════════════════════

/** Ideal wall-clock period per trill note (~14 attacks/sec). */
const TRILL_TARGET_PERIOD_SEC = 0.07;
/** A trill note shorter than this reads as a click, not a pitch — don't emit it. */
const TRILL_MIN_NOTE_SEC = 0.05;

/** Diatonic step cycle (C..B) for resolving the upper auxiliary. */
const STEP_CYCLE: readonly Step[] = ["C", "D", "E", "F", "G", "A", "B"];

/** Chromatic alteration a key signature imposes on a given step (+1 sharp, -1 flat, 0 natural). */
function keyAlterForStep(step: Step, fifths: number): number {
  if (fifths > 0) return SHARP_ORDER.slice(0, fifths).includes(step) ? 1 : 0;
  if (fifths < 0) return FLAT_ORDER.slice(0, -fifths).includes(step) ? -1 : 0;
  return 0;
}

/**
 * MIDI number of the trill's upper auxiliary for a principal pitch.
 *
 * The auxiliary is the diatonic step above, altered by the key signature so
 * the trill stays in-scale — unless the trill carries an explicit accidental,
 * which signals a non-diatonic (chromatic) auxiliary.
 */
function trillUpperMidi(pitch: Pitch, keyFifths: number, trillAccidental: number | undefined): number {
  const idx = STEP_CYCLE.indexOf(pitch.step);
  const upStep = STEP_CYCLE[(idx + 1) % 7]!;
  const upOctave = (idx === 6 ? pitch.octave + 1 : pitch.octave) as Octave;
  const alter = trillAccidental ?? keyAlterForStep(upStep, keyFifths);
  return pitchToMidi({ step: upStep, octave: upOctave, alter });
}

/**
 * Expand a trilled note into rapid alternation between the principal note and
 * its diatonic upper auxiliary.
 *
 * Rate is computed in wall-clock time (≈70 ms per note) rather than a fixed
 * note value, so the trill speed stays musical across tempos. The alternation
 * count is then snapped so every note divides the written duration evenly —
 * keeping all notes (including the last) the same length and ending the trill
 * cleanly on the note boundary.
 *
 * Starts on the principal (lower) note. If the note is too short to fit even a
 * single perceptible alternation, returns `false` so the caller plays it plain
 * (i.e. the trill is omitted rather than emitting an imperceptible blur).
 */
function tryProcessTrill(
  ctx: PartCtx,
  event: NoteEvent,
  measureStartTime: number,
  beatOffset: number,
  baseVelocity: number,
  totalBeats: number,
): boolean {
  const { partIndex, channel, out, timeSig, keyFifths } = ctx;
  const notes = event.notes ?? [];
  if (notes.length === 0) return false;

  const durationSec = eventSeconds(ctx, beatOffset, totalBeats);

  // Even division by the wall-clock target, then back off until each note
  // clears the perceptibility floor. Fewer than 2 notes can't read as a trill.
  let n = Math.round(durationSec / TRILL_TARGET_PERIOD_SEC);
  while (n >= 2 && durationSec / n < TRILL_MIN_NOTE_SEC) n--;
  if (n < 2) return false;

  const subBeats = totalBeats / n;
  const velocity = Math.min(
    127,
    Math.max(
      1,
      applyArticulationVelocity(baseVelocity, event.markings) +
        metricAccentOffset(beatOffset, timeSig) +
        velocityHumanize(measureStartTime, beatOffset),
    ),
  );
  const trillAccidental = event.markings?.trill?.accidental;

  // Principal + upper auxiliary MIDI for each note in the (possibly chord) event.
  const pairs = notes
    .map((note) => ({
      lower: pitchToMidi(note.pitch),
      upper: trillUpperMidi(note.pitch, keyFifths, trillAccidental),
    }))
    .filter((p) => p.lower >= 0 && p.lower <= 127 && p.upper >= 0 && p.upper <= 127);
  if (pairs.length === 0) return false;

  for (let s = 0; s < n; s++) {
    // Start on the principal (lower) note: even steps lower, odd steps upper.
    const useUpper = s % 2 === 1;
    const subBeatOffset = beatOffset + s * subBeats;
    const subStartTime = eventTime(ctx, subBeatOffset);
    const subTimingOffset = ctx.humanizeTiming ? timingHumanize(measureStartTime, subBeatOffset, partIndex) : 0;
    const jitteredStart = Math.max(0, subStartTime + subTimingOffset);
    const subDurationSec = eventSeconds(ctx, subBeatOffset, subBeats);

    for (const pair of pairs) {
      const midiNote = useUpper ? pair.upper : pair.lower;
      out.push({
        type: "noteOn",
        time: jitteredStart,
        nominalTime: subStartTime,
        midiNote,
        velocity,
        partIndex,
        channel,
        scoreBeat: ctx.measureStartBeat + subBeatOffset * ctx.staffMeterRatio,
        scoreDurationBeats: subBeats * ctx.staffMeterRatio,
        scoreEventId: event.id,
      });
      out.push({
        type: "noteOff",
        time: jitteredStart + subDurationSec * 0.9,
        onsetNominalTime: subStartTime,
        midiNote,
        velocity: 0,
        partIndex,
        channel,
        ...(ctx.instrumentAtBeatOffset
          ? { scoreBeat: ctx.measureStartBeat + subBeatOffset * ctx.staffMeterRatio }
          : {}),
      });
    }
  }

  return true;
}

/**
 * Process a grace note group.
 *
 * Grace note timing follows industry-standard engravers conventions:
 * - makeTime (default) / stealPrevious: grace notes are played just before
 *   the beat, stealing time from the preceding duration. The main timeline
 *   cursor is NOT advanced.
 * - stealFollowing: grace notes are played at the current beat, pushing the
 *   following note later. The cursor IS advanced by the total grace duration.
 *
 * Each grace note receives a fixed short duration (GRACE_NOTE_BEATS ≈ 32nd
 * note) regardless of its written value.
 */
function processGrace(
  ctx: PartCtx,
  grace: Grace,
  measureStartTime: number,
  beatOffset: number,
  tupletRatio: number,
): number {
  const events = grace.content;
  if (events.length === 0) return 0;

  const graceBeats = GRACE_NOTE_BEATS * tupletRatio;
  const totalGraceBeats = events.length * graceBeats;
  const following = grace.graceType === "stealFollowing";
  const principalBeat = beatOffset + (following ? totalGraceBeats : 0);
  if (!beatInPlayedSpan(principalBeat * ctx.staffMeterRatio, ctx.playedSpan)) {
    return following ? totalGraceBeats : 0;
  }
  const graceCtx: PartCtx = { ...ctx, playedSpan: undefined, fermataGroups: [] };

  if (following) {
    // Play at current position — main note is pushed later
    let cursor = beatOffset;
    for (const evt of events) {
      const ratio = graceBeats / durationBeats(evt.duration);
      processScopedNoteEvent(graceCtx, evt, measureStartTime, cursor, ratio);
      cursor += graceBeats;
    }
    return totalGraceBeats;
  }

  // makeTime (default) / stealPrevious: play before the beat
  let cursor = Math.max(beatOffset - totalGraceBeats, (ctx.graceBoundaryBeat ?? -Infinity) / ctx.staffMeterRatio);
  for (const evt of events) {
    const ratio = graceBeats / durationBeats(evt.duration);
    processScopedNoteEvent(graceCtx, evt, measureStartTime, cursor, ratio);
    cursor += graceBeats;
  }
  return 0;
}

/**
 * Process a tuplet — apply the tuplet ratio and recurse into content.
 */
function processTuplet(
  ctx: PartCtx,
  tuplet: {
    inner: { duration: Duration; multiple: number };
    outer: { duration: Duration; multiple: number };
    content: SequenceContent[];
  },
  measureStartTime: number,
  beatOffset: number,
  parentTupletRatio: number,
): number {
  // Tuplet ratio: outer beats / inner beats
  // e.g., triplet: 3 eighths in the space of 2 → ratio = 2/3
  const outerBeats = durationBeats(tuplet.outer.duration) * tuplet.outer.multiple;
  const innerBeats = durationBeats(tuplet.inner.duration) * tuplet.inner.multiple;
  const ratio = (outerBeats / innerBeats) * parentTupletRatio;

  let cursor = beatOffset;
  for (const item of tuplet.content) {
    cursor += processContentItem(ctx, item, measureStartTime, cursor, ratio);
  }

  return outerBeats * parentTupletRatio;
}

/**
 * Process a multi-note tremolo — alternate between the two notes.
 */
function processTremolo(
  ctx: PartCtx,
  tremolo: {
    content: NoteEvent[];
    marks: number;
    outer: { duration: Duration; multiple: number };
  },
  measureStartTime: number,
  beatOffset: number,
  tupletRatio: number,
): number {
  const outerBeats = durationBeats(tremolo.outer.duration) * tremolo.outer.multiple * tupletRatio;

  if (tremolo.content.length < 2) return outerBeats;

  const subdivisions = Math.pow(2, tremolo.marks);
  const subdivBeats = outerBeats / subdivisions;

  for (let s = 0; s < subdivisions; s++) {
    const noteEvent = tremolo.content[s % 2]!;
    const subBeatOffset = beatOffset + s * subdivBeats;
    const subRatio = subdivBeats / durationBeats(noteEvent.duration);

    processScopedNoteEvent(ctx, noteEvent, measureStartTime, subBeatOffset, subRatio);
  }

  return outerBeats;
}

// ═══════════════════════════════════════════
// Active time signature resolution
// ═══════════════════════════════════════════

/** Resolve the active key signature (circle-of-fifths) at a given measure index. */
function resolveActiveKeyFifths(globalMeasures: readonly GlobalMeasure[], measureIdx: number): number {
  for (let m = measureIdx; m >= 0; m--) {
    const key = globalMeasures[m]!.key;
    if (key) return key.fifths;
  }
  return 0;
}
