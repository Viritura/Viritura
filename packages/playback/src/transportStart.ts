import type { MidiTimeline } from "@viritura/audio";
import {
  scorePositionAt,
  sourceMeasureBeatToSeconds,
  type PlayheadTimeline,
  type ScorePosition,
} from "./playheadResolver";

export interface PendingPlaybackStart {
  seconds: number;
  /** Authored origin of a selection seek or interrupted transport. Each
   * timeline regeneration re-resolves `seconds` from it, so the next start
   * stays on the same note even when an edit changes tempo or form. */
  scorePosition?: ScorePosition;
}

/**
 * The start that survives a timeline regeneration. A playing or paused
 * transport (`transportSeconds` non-null) keeps its musical position, and a
 * seek the previous timeline could not place takes precedence.
 */
export function pendingStartAfterRegeneration(
  current: PendingPlaybackStart | null,
  transportSeconds: number | null,
  previousTimeline: PlayheadTimeline | null,
  deferredSeek: ScorePosition | null,
): PendingPlaybackStart | null {
  let pending = current;
  if (!pending && transportSeconds !== null) {
    pending = {
      seconds: transportSeconds,
      scorePosition:
        previousTimeline && transportSeconds > 0 ? scorePositionAt(previousTimeline, transportSeconds) : undefined,
    };
  }
  return deferredSeek ? { seconds: pending?.seconds ?? 0, scorePosition: deferredSeek } : pending;
}

/**
 * Move a pending start to its score position on a regenerated timeline.
 * Mutates in place to keep play()'s newer-seek identity check; returns the
 * new time only when it changed.
 */
export function reresolvePendingStart(
  pending: PendingPlaybackStart | null,
  timeline: PlayheadTimeline,
  duration: number,
): number | null {
  const target = pending?.scorePosition;
  const resolved = target && sourceMeasureBeatToSeconds(timeline, target.measureIndex, target.beat, target.occurrence);
  if (!pending || typeof resolved !== "number") return null;
  const seconds = Math.max(0, Math.min(resolved, duration));
  if (seconds === pending.seconds) return null;
  pending.seconds = seconds;
  return seconds;
}

/** Never start an older engine timeline after score compilation has failed. */
export function requirePlayableTimeline(timeline: MidiTimeline | null): MidiTimeline {
  if (!timeline) throw new Error("No playable score timeline is available.");
  return timeline;
}

/** New seeks during preparation take precedence over the original request. */
export function resolveTransportStart(
  explicitSeconds: number | undefined,
  resumeAt: number,
  pendingAtRequest: PendingPlaybackStart | null,
  latestPending: PendingPlaybackStart | null,
): number {
  if (latestPending !== pendingAtRequest) return latestPending?.seconds ?? 0;
  return explicitSeconds ?? pendingAtRequest?.seconds ?? resumeAt;
}
