import { isRest, type EventPlayback, type NoteEvent, type Score } from "@viritura/core";
import type { SelectionState } from "../store/selectionStore";
import { applySelectionWriteback, planSelectionWriteback } from "../score/condensedWriteback";
import { getEventAtLocation, type EventLocation } from "../score/ElementPath";

export type PlaybackOverrideField = keyof EventPlayback;

/** Field changes to apply; `undefined` returns the field to the notation default. */
export type PlaybackOverridePatch = { [K in PlaybackOverrideField]?: EventPlayback[K] | undefined };

/** A field's shared value across the selection: unset everywhere, one value, or mixed. */
export type OverrideSummaryValue<T> = { kind: "notation" } | { kind: "value"; value: T } | { kind: "mixed" };

export type PlaybackOverrideSummary = {
  readonly [K in PlaybackOverrideField]-?: OverrideSummaryValue<NonNullable<EventPlayback[K]>>;
} & { readonly eventCount: number };

function soundingEvent(score: Score, location: EventLocation): NoteEvent | null {
  const event = getEventAtLocation(score, location);
  return event?.type === "event" && !isRest(event) ? event : null;
}

/** Write `patch` onto every sounding event in the selection; returns null when nothing changes. */
export function setPlaybackOverride(
  score: Score,
  selection: SelectionState,
  patch: PlaybackOverridePatch,
  selectedScoreIndex?: number,
): Score | null {
  return applySelectionWriteback(
    score,
    selection,
    (draft, location) => {
      const event = soundingEvent(draft, location);
      if (!event) return;
      const playback: Record<string, unknown> = { ...event.playback };
      for (const [field, value] of Object.entries(patch)) {
        if (value === undefined || value === 0) delete playback[field];
        else playback[field] = value;
      }
      if (Object.keys(playback).length > 0) event.playback = playback as EventPlayback;
      else delete event.playback;
    },
    selectedScoreIndex,
  );
}

function summarizeField<T>(values: readonly (T | undefined)[]): OverrideSummaryValue<T> {
  const first = values[0];
  if (values.some((value) => value !== first)) return { kind: "mixed" };
  return first === undefined ? { kind: "notation" } : { kind: "value", value: first };
}

/** Shared override values across the selection's sounding events, or null when it has none. */
export function summarizePlaybackOverrides(
  score: Score,
  selection: SelectionState,
  selectedScoreIndex?: number,
): PlaybackOverrideSummary | null {
  const events = planSelectionWriteback(score, selection, selectedScoreIndex)
    .sourceEvents.map((location) => soundingEvent(score, location))
    .filter((event): event is NoteEvent => event !== null);
  if (events.length === 0) return null;
  const values = <K extends PlaybackOverrideField>(key: K) => events.map((event) => event.playback?.[key]);
  return {
    eventCount: events.length,
    technique: summarizeField(values("technique")),
    connection: summarizeField(values("connection")),
    legatoSpeed: summarizeField(values("legatoSpeed")),
    offsetMs: summarizeField(values("offsetMs")),
  };
}
