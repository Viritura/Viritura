import type { Part, Score } from "@viritura/core";
import type { MidiEvent, MidiTimeline, TimelineDiagnostic } from "./types";
import { realizeNavigatedEvents, type PlayedMeasureSpan } from "./navigation";
import { applyGlissandoPlayback, partHasGlissando } from "./glissandoPlayback";
import { compareEvents } from "./eventOrder";
import { explicitLaneIds, sortedLanes } from "./physicalChannels";
import { applyTremoloPrograms } from "./technique";

/** One part's performed events before physical channel assignment. */
export interface PartPlayback {
  /** Sorted by `compareEvents`. Shared between timelines; never mutated. */
  readonly events: readonly MidiEvent[];
  readonly lanes: readonly string[];
  /** Explicit `playbackLaneId`s only, without the per-part default lane. */
  readonly laneIds: readonly string[];
  readonly glissandoDiagnostics: readonly TimelineDiagnostic[];
}

/** Score-wide inputs of the per-part passes within one timeline build. */
export interface PartPassContext {
  readonly score: Score;
  /** The written-order timing the part's raw events were generated against. */
  readonly written: Pick<MidiTimeline, "model" | "measureStartBeats">;
  /** The performed timeline frame; its events are supplied per part. */
  readonly frame: Omit<MidiTimeline, "events">;
  /** Present when the itinerary jumps or plays partial bars. */
  readonly navigation?: readonly PlayedMeasureSpan[];
}

/**
 * Run navigation and glissando realization over one part. Every
 * pass pairs or carries events only within a part, so the result is that
 * part's share of a whole-score realization.
 */
export function realizePartPlayback(
  context: PartPassContext,
  part: Part,
  partIndex: number,
  rawEvents: MidiEvent[],
  crossJumpContinuations: ReadonlyMap<number, readonly MidiEvent[]>,
  initialProgram?: number,
  tremoloNotes: ReadonlySet<MidiEvent> = new Set(),
): PartPlayback {
  let events = rawEvents;
  applyTremoloPrograms(events, tremoloNotes, initialProgram ?? -1);
  events.sort(compareEvents);
  events = realizeNavigation(context, events, crossJumpContinuations);
  let glissandoDiagnostics: TimelineDiagnostic[] = [];
  if (partHasGlissando(context.score, partIndex)) {
    const view: MidiTimeline = { ...context.frame, events };
    glissandoDiagnostics = applyGlissandoPlayback(context.score, view, partIndex);
    events = view.events;
  }
  events.sort(compareEvents);
  return {
    events,
    lanes: sortedLanes(events),
    laneIds: explicitLaneIds(events),
    glissandoDiagnostics,
  };
}

/** Lay one event list (a part or the chord track) along the performed itinerary. */
export function realizeNavigation(
  context: PartPassContext,
  events: MidiEvent[],
  crossJumpContinuations: ReadonlyMap<number, readonly MidiEvent[]> = new Map(),
): MidiEvent[] {
  if (!context.navigation) return events;
  return realizeNavigatedEvents(
    { ...context.written, events },
    context.navigation,
    context.frame.model,
    crossJumpContinuations,
  );
}
