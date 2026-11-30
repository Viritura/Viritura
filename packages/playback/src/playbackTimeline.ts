import type { Score } from "@viritura/core";
import type { MidiTimeline as EngineMidiTimeline } from "@viritura/audio";
import {
  generateTimeline,
  getChordPlaybackPart,
  type MidiTimeline as ScoreMidiTimeline,
  type TimelineDiagnostic,
} from "@viritura/midi";
import type { SoundProfileRegistry } from "@viritura/sound-profiles";
import { resolvePlaybackPrograms, resolveScorePlaybackParts } from "./soundProfileRuntime";

export function createScorePlaybackTimeline(
  score: Score,
  registry: SoundProfileRegistry | undefined,
  onDiagnostic: (diagnostic: TimelineDiagnostic) => void,
): { midiTimeline: ScoreMidiTimeline; timeline: EngineMidiTimeline } {
  const parts = resolveScorePlaybackParts(score, registry);
  const { partPrograms, instrumentPrograms } = resolvePlaybackPrograms(parts);
  const midiTimeline = generateTimeline(score, {
    partPrograms,
    instrumentPrograms,
    includeGlobalChords: true,
    onDiagnostic,
  });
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
  return { midiTimeline, timeline };
}
