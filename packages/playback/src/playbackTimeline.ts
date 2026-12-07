import type { Score } from "@viritura/core";
import type { MidiTimeline as EngineMidiTimeline } from "@viritura/audio";
import {
  generateTimeline,
  getChordPlaybackPart,
  type MidiTimeline as ScoreMidiTimeline,
  type TimelineCache,
  type TimelineDiagnostic,
} from "@viritura/midi";
import type { SoundProfileRegistry } from "@viritura/sound-profiles";
import { resolvePlaybackPrograms, resolveScorePlaybackParts } from "./soundProfileRuntime";
import { seedTimelineLanes } from "./samplerSignature";

// A reused score timeline implies the same global data and part count, which
// are the only other inputs to the engine wrapper.
const engineTimelines = new WeakMap<ScoreMidiTimeline, EngineMidiTimeline>();

/**
 * Build the playback timeline. Pass a long-lived `cache` to recompute only the
 * parts an edit touched; an unchanged result returns the previous objects.
 */
export function createScorePlaybackTimeline(
  score: Score,
  registry: SoundProfileRegistry | undefined,
  onDiagnostic: (diagnostic: TimelineDiagnostic) => void,
  cache?: TimelineCache,
  accompanimentSeed?: string,
): { midiTimeline: ScoreMidiTimeline; timeline: EngineMidiTimeline } {
  const parts = resolveScorePlaybackParts(score, registry);
  const { partPrograms, instrumentPrograms } = resolvePlaybackPrograms(parts);
  const midiTimeline = generateTimeline(score, {
    partPrograms,
    instrumentPrograms,
    includeGlobalChords: true,
    onDiagnostic,
    cache,
    accompanimentSeed,
  });
  const reused = engineTimelines.get(midiTimeline);
  if (reused) return { midiTimeline, timeline: reused };
  const timeline: EngineMidiTimeline = {
    chasePartIndices: getChordPlaybackPart(score) ? [score.parts.length] : [],
    events: midiTimeline.events,
    duration: midiTimeline.duration,
    tempoMap: midiTimeline.tempoMap.map((entry) => ({
      measureIndex: entry.measureIndex,
      beat: entry.beatInMeasure,
      time: entry.timeSeconds,
      bpm: entry.bpm,
    })),
    measureStartTimes: midiTimeline.measureStartTimes,
  };
  engineTimelines.set(midiTimeline, timeline);
  if (midiTimeline.playbackLaneIds) seedTimelineLanes(timeline, midiTimeline.playbackLaneIds);
  return { midiTimeline, timeline };
}
