import type { MidiEvent, TimelineDiagnostic } from "./types";

/** GM percussion channel (0-based; channel 10 in 1-based MIDI numbering). */
export const GM_DRUM_CHANNEL = 9;

const MELODIC_CHANNELS = [0, 1, 2, 3, 4, 5, 6, 7, 8, 10, 11, 12, 13, 14, 15];

/** One part's (or the chord track's) sorted lane IDs. */
export interface ChannelLanes {
  readonly partIndex: number;
  readonly lanes: readonly string[];
  readonly percussion: boolean;
}

function laneOf(event: MidiEvent): string {
  return event.playbackLaneId ?? `part:${event.partIndex}`;
}

/** The sorted unique lanes an event list plays on. */
export function sortedLanes(events: readonly MidiEvent[]): string[] {
  return [...new Set(events.map(laneOf))].sort();
}

/** The sorted distinct explicit `playbackLaneId`s an event list carries. */
export function explicitLaneIds(events: readonly MidiEvent[]): string[] {
  const ids = new Set<string>();
  for (const event of events) if (event.playbackLaneId !== undefined) ids.add(event.playbackLaneId);
  return [...ids].sort();
}

/** Assign one MIDI 1 channel per independent dynamic lane where possible.
 *  Internal SF2 playback ignores this projection and allocates unbounded synth
 *  instances; this mapping is for Web MIDI and future SMF export. Runs arrive
 *  in part order. */
export function assignPhysicalMidiChannels(runs: readonly ChannelLanes[]): {
  channelByLane: Map<string, number>;
  diagnostics: TimelineDiagnostic[];
} {
  const channelByLane = new Map<string, number>();
  const diagnostics: TimelineDiagnostic[] = [];
  let melodicIndex = 0;
  for (const { partIndex, lanes, percussion } of runs) {
    if (percussion) {
      for (const laneId of lanes) channelByLane.set(laneId, GM_DRUM_CHANNEL);
      if (lanes.length > 1) {
        diagnostics.push({
          code: "percussion-lane-collapse",
          message: `Physical MIDI collapses ${lanes.length} scoped percussion lanes in part ${partIndex} onto channel 10.`,
          playbackLaneIds: [...lanes],
        });
      }
      continue;
    }
    for (const laneId of lanes) {
      if (melodicIndex < MELODIC_CHANNELS.length) {
        channelByLane.set(laneId, MELODIC_CHANNELS[melodicIndex++]!);
      } else {
        channelByLane.set(laneId, MELODIC_CHANNELS[melodicIndex++ % MELODIC_CHANNELS.length]!);
        diagnostics.push({
          code: "midi-channel-capacity",
          message: `Physical MIDI channel capacity exceeded; lane ${laneId} must share a channel.`,
          playbackLaneIds: [laneId],
        });
      }
    }
  }
  return { channelByLane, diagnostics };
}

/** Events carrying their assigned channel; events already on it are shared, not copied. */
export function stampChannels(
  events: readonly MidiEvent[],
  channelByLane: ReadonlyMap<string, number>,
): readonly MidiEvent[] {
  return events.map((event) => {
    const channel = channelByLane.get(laneOf(event)) ?? event.channel;
    return channel === event.channel ? event : { ...event, channel };
  });
}
