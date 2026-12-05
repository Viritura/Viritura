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

/** What a sampler graph is built for, or what a timeline needs from one. */
export interface SamplerGraphKey {
  /** Instruments, part list and sound profile; any change needs a new graph. */
  readonly routing: string;
  /** Explicit playback lanes per part index (and the chord track). */
  readonly lanes: ReadonlyMap<number, readonly string[]>;
}

export function samplerGraphKey(score: Score, timeline: EngineMidiTimeline | null): SamplerGraphKey {
  const partIds = playbackPartIds(score);
  const lanes = new Map(timeline ? timelineLanes(timeline) : undefined);
  if (getChordPlaybackPart(score)) lanes.set(score.parts.length, [CHORDS_PART_ID]);
  const parts = score.parts.map(cachedPartSignature).join("§");
  return { routing: `${parts}#${partIds.join("|")}#${JSON.stringify(score.soundProfile ?? null)}`, lanes };
}

/**
 * Whether a graph built for `installed` can play a timeline that needs
 * `required`. A lane whose last note was deleted keeps an idle sampler
 * instead of re-creating every SF2 synth; a new lane or routing change cannot
 * be served.
 */
export function samplerGraphServes(installed: SamplerGraphKey | null, required: SamplerGraphKey): boolean {
  if (!installed || installed.routing !== required.routing) return false;
  for (const [partIndex, lanes] of required.lanes) {
    // Mirrors laneIdsByPart: a part built without explicit lanes got its default lane.
    const built = installed.lanes.get(partIndex) ?? [`part:${partIndex}`];
    if (!lanes.every((lane) => built.includes(lane))) return false;
  }
  return true;
}
