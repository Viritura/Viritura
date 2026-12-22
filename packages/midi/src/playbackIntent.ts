/**
 * Library-neutral playback intent for each performed note: which playing
 * technique sounds it and how it joins the preceding note. Notation supplies
 * the defaults; `event.playback` overrides any field per event.
 */
import type { EventPlayback, PlaybackConnection, PlaybackTechnique } from "@viritura/core";
import type { Articulations, PerformanceEvent, PerformanceNote, PlayingState } from "./performanceEvents";

/** Staccato notes this short or shorter are played spiccato (off the string). */
const SPICCATO_MAX_SECONDS = 0.2;
/** A note starting within this gap of the previous note's end is connected to it. */
const CONTIGUOUS_SECONDS = 0.01;
const ONSET_EPS = 1e-6;

const SHORT_TECHNIQUES: ReadonlySet<PlaybackTechnique> = new Set([
  "staccato",
  "spiccato",
  "staccatissimo",
  "sfz",
  "pizzicato",
  "bartok",
  "colLegno",
]);

export function isShortTechnique(technique: PlaybackTechnique): boolean {
  return SHORT_TECHNIQUES.has(technique);
}

/** Standard string-section reading of the written marks and playing state. */
export function derivedTechnique(
  marks: Articulations,
  state: PlayingState,
  durationSeconds: number,
): PlaybackTechnique {
  if (state.pizzicato) return "pizzicato";
  if (state.trill) return "trill";
  if (state.tremolo) return "tremolo";
  if (state.harmonic) return "harmonic";
  if (marks.staccatissimo) return "staccatissimo";
  if (marks.staccato) {
    if (marks.accent || marks.marcato) return "sfz";
    return durationSeconds <= SPICCATO_MAX_SECONDS ? "spiccato" : "staccato";
  }
  if (marks.accent || marks.marcato) return "marcato";
  return "sustain";
}

/** Apply an event's timing nudge: the attack moves, the release stays put. */
export function applyTimingOffset(note: PerformanceNote, playback: EventPlayback | undefined): void {
  const offset = (playback?.offsetMs ?? 0) / 1000;
  if (offset === 0) return;
  const end = note.startTime + note.duration;
  note.startTime = Math.max(0, Math.min(note.startTime + offset, end));
  note.duration = end - note.startTime;
}

interface OnsetGroup {
  readonly time: number;
  readonly notes: PerformanceNote[];
}

function onsetGroups(events: readonly PerformanceEvent[]): OnsetGroup[] {
  const groups: OnsetGroup[] = [];
  for (const event of events) {
    if (event.kind !== "noteOn") continue;
    const last = groups.at(-1);
    if (last && Math.abs(last.time - event.note.startTime) <= ONSET_EPS) last.notes.push(event.note);
    else groups.push({ time: event.note.startTime, notes: [event.note] });
  }
  return groups;
}

function derivedConnection(previous: OnsetGroup | undefined, group: OnsetGroup): PlaybackConnection {
  if (!previous) return "attack";
  const end = Math.max(...previous.notes.map((note) => note.startTime + note.duration));
  if (Math.abs(end - group.time) > CONTIGUOUS_SECONDS) return "attack";
  // A chord on either side has no single line to connect.
  if (previous.notes.length > 1 || group.notes.length > 1) return "attack";
  const from = previous.notes[0]!;
  const to = group.notes[0]!;
  if (isShortTechnique(from.technique) || isShortTechnique(to.technique)) return "detached";
  if (from.articulations.legato) return from.pitch === to.pitch ? "rebow" : "legato";
  // String players change bow between unslurred sustained notes without a gap.
  return "rebow";
}

/**
 * Resolve how each note joins the line before it, reading the part's notes as
 * a single line in onset order (the order a mapper sees them). A connection
 * already set from an explicit per-event override is kept. Each note also
 * learns how the following note joins it, so a mapper can choose its release
 * (overlap for legato, no gap for a rebow) before the next note arrives.
 */
export function resolveConnections(events: readonly PerformanceEvent[]): void {
  let previous: OnsetGroup | undefined;
  for (const group of onsetGroups(events)) {
    const derived = derivedConnection(previous, group);
    for (const note of group.notes) note.connection ??= derived;
    if (previous) for (const note of previous.notes) note.nextConnection = group.notes[0]!.connection;
    previous = group;
  }
}
