import { voiceChordSymbol, type ChordSymbol, type Score } from "@viritura/core";
import type { ISampler } from "@viritura/audio";
import type { VstTransport } from "./vstTransport";

interface BrowserVoice {
  sampler: ISampler;
  context: AudioContext;
}

interface ChordPreviewTarget {
  partIndex: number;
  browser(current: () => boolean): Promise<BrowserVoice | null>;
  native?: {
    transport: VstTransport;
    prepare(): Promise<void>;
  };
}

// A bounded key hold lets the piano decay before its own release envelope.
// Never use pedal sustain or a channel-wide panic as the normal deadline.
const CHORD_PREVIEW_HOLD_MS = 3_000;

/** Serialize cold preparation and invalidate old clicks before they can sound. */
function createChordPreview() {
  let revision = 0;
  let pending: Promise<void> = Promise.resolve();
  let active: { id: number; stopping?: Promise<void>; release(): void | Promise<void> } | undefined;
  let requested = false;

  const silence = async (id = active?.id) => {
    const voice = active;
    if (!voice || voice.id !== id) return;
    voice.stopping ??= (async () => {
      await voice.release();
      if (active === voice) active = undefined;
    })().finally(() => {
      voice.stopping = undefined;
    });
    await voice.stopping;
  };

  const cancel = () => {
    revision++;
    requested = false;
    // Release immediately, but include the asynchronous native stop in the
    // serialization barrier. A later audition must not overtake that stop.
    const cancelled = Promise.all([pending, silence()])
      .then(() => active === undefined)
      .catch((error: unknown) => {
        // Retain the voice for a retry. Fire-and-forget UI cancellations must
        // report failure without poisoning all subsequent transport barriers.
        console.warn("[Audio] Chord preview cancellation failed:", error);
        return false;
      });
    pending = cancelled.then(() => {});
    return cancelled;
  };

  const preview = (
    chord: ChordSymbol,
    target: ChordPreviewTarget | undefined,
    eligible: () => boolean,
  ): Promise<void> => {
    const request = ++revision;
    requested = true;
    const voicing = voiceChordSymbol(chord);
    const notes = [...voicing.leftHand, ...voicing.rightHand];
    const previous = pending;
    pending = (async () => {
      await previous;
      const current = () => request === revision && eligible();
      if (request !== revision) return;
      await silence();
      if (!target || !notes.length || !current()) return;
      if (target.native?.transport.previewChord) {
        await target.native.prepare();
        if (!current()) return;
        const transport = target.native.transport;
        const voiced = await transport.previewChord!(target.partIndex, notes, 80, CHORD_PREVIEW_HOLD_MS);
        if (voiced) {
          active = { id: request, release: () => transport.stop() };
          if (!current()) await silence(request);
          return;
        }
      }
      const voice = await target.browser(current);
      if (!voice || !current()) return;
      const { sampler, context } = voice;
      sampler.setPlaybackMuted?.(false);
      active = {
        id: request,
        release: () => {
          // ISampler uses MIDI pitch/channel addressing. Remove this audition's
          // queued offs before the next ID can reuse any of its pitches.
          sampler.cancelScheduledNotes?.(-Infinity);
          sampler.allNotesOff();
        },
      };
      sampler.sendControl?.(64, 0);
      sampler.sendControl?.(66, 0);
      const start = context.currentTime;
      for (const note of notes) {
        sampler.noteOn(note, 80, start);
        sampler.noteOff(note, start + CHORD_PREVIEW_HOLD_MS / 1000);
      }
    })();
    // Keep the serialization chain usable if a device or resource load fails.
    pending = pending
      .catch((error: unknown) => {
        console.warn("[Audio] Chord preview failed:", error);
      })
      .finally(() => {
        if (request === revision && active?.id !== request) requested = false;
      });
    return pending;
  };
  return { preview, cancel, isActive: () => requested || active !== undefined };
}

interface ChordPreviewPublication {
  score: Score | null | undefined;
  mode: "web" | "native";
  transport: VstTransport | undefined;
  audition(chord: ChordSymbol): Promise<void>;
}

/** JSON-equivalent content equality. Immer snapshots share unchanged subtrees,
 * so identity short-circuits keep this proportional to the edited path rather
 * than serializing the whole score on every publication. */
function sameContent(left: unknown, right: unknown): boolean {
  if (left === right) return true;
  if (!left || !right || typeof left !== "object" || typeof right !== "object") return false;
  if (Array.isArray(left) || Array.isArray(right)) {
    if (!Array.isArray(left) || !Array.isArray(right) || left.length !== right.length) return false;
    return left.every((item, index) => sameContent(item, right[index]));
  }
  const leftRecord = left as Record<string, unknown>;
  const rightRecord = right as Record<string, unknown>;
  const leftKeys = Object.keys(leftRecord).filter((key) => leftRecord[key] !== undefined);
  const rightKeys = Object.keys(rightRecord).filter((key) => rightRecord[key] !== undefined);
  if (leftKeys.length !== rightKeys.length) return false;
  return leftKeys.every((key) => Object.hasOwn(rightRecord, key) && sameContent(leftRecord[key], rightRecord[key]));
}

/** Commit handlers run before React publishes the edited score. The editor
 * reparses deferred MNX, so correlate by content, not object identity or a
 * timeout. Only the expected publication may launch a queued commit audition. */
export function createPublishedChordPreview() {
  const voice = createChordPreview();
  let publication: ChordPreviewPublication | undefined;
  let pending: { chord: ChordSymbol; score: Score | null } | undefined;
  let expectedPublications: (Score | null)[] = [];
  let publishedScore: Score | null = null;

  const cancel = () => {
    pending = undefined;
    expectedPublications = [];
    return voice.cancel();
  };

  const takeExpected = (score: Score | null): boolean => {
    const remaining = expectedPublications.filter((expected) => !sameContent(expected, score));
    const found = remaining.length < expectedPublications.length;
    expectedPublications = remaining;
    return found;
  };

  const publish = (next: ChordPreviewPublication, invalidate?: () => void) => {
    const request = pending;
    const sameDevice = publication?.mode === next.mode && publication.transport === next.transport;
    const nextScore = next.score ?? null;
    publication = next;
    // Republishing parsed/immutable snapshots or refreshing callbacks is not
    // an audio lifetime boundary. Keep warming and sounding auditions alive.
    if (sameDevice && sameContent(nextScore, publishedScore)) return;
    publishedScore = nextScore;
    invalidate?.();
    const requestMatches = request !== undefined && sameContent(request.score, publishedScore);
    if (request && sameDevice && !requestMatches && takeExpected(publishedScore)) {
      // Deferred rendering can publish an earlier commit after a newer click.
      // Keep only the newest audition, but do not mistake this for a new document.
      void voice.cancel();
      return;
    }
    void cancel();
    if (request && sameDevice && requestMatches) void next.audition(request.chord);
  };

  const request = (chord: ChordSymbol, updatedScore?: Score): Promise<void> => {
    pending = undefined;
    const expected = updatedScore ?? publishedScore;
    if (publication && sameContent(expected, publishedScore)) {
      expectedPublications = [];
      return publication.audition(chord);
    }
    const cancelled = voice.cancel();
    pending = { chord, score: expected };
    expectedPublications.push(expected);
    return cancelled.then(() => {});
  };

  return { preview: voice.preview, isActive: voice.isActive, cancel, publish, request };
}
