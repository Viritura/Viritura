import { CHORDS_PART_ID, type Part, type Score } from "@viritura/core";
import type { MidiTimeline as EngineMidiTimeline } from "@viritura/audio";
import { getChordPlaybackPart } from "@viritura/midi";
import { partSignature } from "./playbackReducer";
import { playbackPartIds } from "./mixerIdentity";

// Published timelines and edited parts are replaced rather than mutated, so
// identity keys let unchanged inputs skip their O(events) and O(measures) walks.
const lanesByTimeline = new WeakMap<EngineMidiTimeline, ReadonlyMap<number, readonly string[]>>();
const signatureByPart = new WeakMap<Part, string>();

function timelineLanes(timeline: EngineMidiTimeline): ReadonlyMap<number, readonly string[]> {
  const cached = lanesByTimeline.get(timeline);
  if (cached) return cached;
  const sets = new Map<number, Set<string>>();
  for (const event of timeline.events) {
    if (!event.playbackLaneId) continue;
    const set = sets.get(event.partIndex) ?? new Set<string>();
    set.add(event.playbackLaneId);
    sets.set(event.partIndex, set);
  }
  const lanes = new Map([...sets].map(([partIndex, set]) => [partIndex, [...set].sort()] as const));
  lanesByTimeline.set(timeline, lanes);
  return lanes;
}

/** Record lanes the timeline generator already collected per part, so
 *  signatures and sampler setup skip the scan over every event. */
export function seedTimelineLanes(
  timeline: EngineMidiTimeline,
  laneIdsByPartIndex: readonly (readonly string[])[],
): void {
  const lanes = new Map<number, readonly string[]>();
  laneIdsByPartIndex.forEach((ids, partIndex) => {
    if (ids.length > 0) lanes.set(partIndex, ids);
  });
  lanesByTimeline.set(timeline, lanes);
}

/** Playback lanes per part index; parts without events keep one default lane. */
export function laneIdsByPart(timeline: EngineMidiTimeline | null, partCount: number): Map<number, string[]> {
  const lanes = timeline ? timelineLanes(timeline) : undefined;
  return new Map(
    Array.from({ length: partCount }, (_, partIndex) => [
      partIndex,
      [...(lanes?.get(partIndex) ?? [`part:${partIndex}`])],
    ]),
  );
}

function cachedPartSignature(part: Part): string {
  let signature = signatureByPart.get(part);
  if (signature === undefined) {
    signature = partSignature(part);
    signatureByPart.set(part, signature);
  }
  return signature;
}

/** Changes only when the sampler graph must be rebuilt: instruments, part list, sound profile, or lanes. */
export function samplerSignature(score: Score, timeline: EngineMidiTimeline | null): string {
  const partIds = playbackPartIds(score);
  const laneMap = laneIdsByPart(timeline, partIds.length);
  if (getChordPlaybackPart(score)) laneMap.set(score.parts.length, [CHORDS_PART_ID]);
  const lanes = [...laneMap.entries()].map(([partIndex, ids]) => `${partIndex}:${ids.join(",")}`).join("|");
  const parts = score.parts.map(cachedPartSignature).join("§");
  return `${parts}#${partIds.join("|")}#${JSON.stringify(score.soundProfile ?? null)}#${lanes}`;
}
