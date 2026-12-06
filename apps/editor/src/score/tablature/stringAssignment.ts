import type {
  Duration,
  MultiNoteTremolo,
  Note,
  Part,
  PositionedStringConfig,
  SequenceContent,
  Tuplet,
} from "@viritura/core";
import { DURATION_BEATS, pitchToMidi, tupletTimeScale } from "@viritura/core";

/** Highest fret the automatic assignment will use. */
const MAX_FRET = 24;
/** Fretted spans wider than this many frets are penalized as hard stretches. */
const COMFORTABLE_SPAN = 4;

interface Placement {
  strings: (number | null)[];
  placed: number;
  cost: number;
}

/**
 * Choose a string (1-based) for each sounding pitch so no two notes share a
 * string, placing as many notes as possible at the lowest, most compact fret
 * positions. Returns null for pitches no free string can reach.
 */
export function assignChordStrings(
  pitches: readonly number[],
  openStrings: readonly number[],
  occupied: ReadonlySet<number> = new Set(),
): (number | null)[] {
  let best: Placement = { strings: pitches.map(() => null), placed: -1, cost: Infinity };
  const chosen: (number | null)[] = pitches.map(() => null);
  const used = new Set(occupied);
  const seen = new Map<string, number>();
  const visit = (i: number, minFret: number, maxFret: number, fretSum: number, placed: number): void => {
    const remaining = pitches.length - i;
    if (placed + remaining < best.placed) return;
    if (placed + remaining === best.placed && fretSum >= best.cost) return;
    const state = `${i}:${Array.from(used)
      .sort((a, b) => a - b)
      .join(",")}:${minFret}:${maxFret}`;
    const previousCost = seen.get(state);
    if (previousCost !== undefined && previousCost <= fretSum) return;
    seen.set(state, fretSum);

    if (i === pitches.length) {
      const span = minFret !== Number.POSITIVE_INFINITY ? maxFret - minFret : 0;
      const cost = fretSum + Math.max(0, span - COMFORTABLE_SPAN) * 10;
      if (placed > best.placed || (placed === best.placed && cost < best.cost)) {
        best = { strings: [...chosen], placed, cost };
      }
      return;
    }

    const triedOpenStrings = new Set<number>();
    openStrings.forEach((open, index) => {
      const fret = pitches[i]! - open;
      const string = index + 1;
      if (fret < 0 || fret > MAX_FRET || used.has(string) || triedOpenStrings.has(open)) return;
      triedOpenStrings.add(open);
      used.add(string);
      chosen[i] = string;
      visit(
        i + 1,
        fret > 0 ? Math.min(minFret, fret) : minFret,
        fret > 0 ? Math.max(maxFret, fret) : maxFret,
        fretSum + fret,
        placed + 1,
      );
      chosen[i] = null;
      used.delete(string);
    });
    chosen[i] = null;
    visit(i + 1, minFret, maxFret, fretSum, placed);
  };
  visit(0, Number.POSITIVE_INFINITY, 0, 0, 0);
  return best.strings;
}

interface StringConfigChange {
  beat: number;
  config: PositionedStringConfig["config"];
  graceIndex: number | undefined;
}

function configBeat(config: PositionedStringConfig): number {
  const fraction = config.position?.fraction;
  return fraction ? (fraction[0] / fraction[1]) * 4 : 0;
}

function durationBeats(duration: Duration): number {
  let beats = DURATION_BEATS[duration.base];
  let dotValue = beats / 2;
  for (let dot = 0; dot < (duration.dots ?? 0); dot++) {
    beats += dotValue;
    dotValue /= 2;
  }
  return beats;
}

function tupletBeats(tuplet: Tuplet, scale: number): number {
  return durationBeats(tuplet.outer.duration) * tuplet.outer.multiple * scale;
}

function tremoloBeats(tremolo: MultiNoteTremolo, scale: number): number {
  return durationBeats(tremolo.outer.duration) * tremolo.outer.multiple * scale;
}

function walkTimedContent(
  content: readonly SequenceContent[],
  startBeat: number,
  scale: number,
  visit: (event: Extract<SequenceContent, { type: "event" }>, beat: number) => void,
): number {
  let beat = startBeat;
  for (const item of content) {
    switch (item.type) {
      case "event":
        visit(item, beat);
        beat += durationBeats(item.duration) * scale;
        break;
      case "space":
        beat += (item.duration[0] / item.duration[1]) * 4 * scale;
        break;
      case "tuplet": {
        const innerScale = tupletTimeScale(item) * scale;
        walkTimedContent(item.content, beat, innerScale, visit);
        beat += tupletBeats(item, scale);
        break;
      }
      case "grace": {
        for (const event of item.content) {
          visit(event, beat);
          beat += durationBeats(event.duration) * scale;
        }
        break;
      }
      case "tremolo": {
        const outerBeats = tremoloBeats(item, scale);
        const writtenBeats = item.content.reduce((sum, event) => sum + durationBeats(event.duration), 0);
        const eventScale = outerBeats / Math.max(1, writtenBeats);
        for (const event of item.content) {
          visit(event, beat);
          beat += durationBeats(event.duration) * eventScale;
        }
        break;
      }
    }
  }
  return beat;
}

/**
 * Give every pitched note without tablature a string, using the tuning in
 * effect at its onset. Notes that already carry `tab` are kept and their
 * strings are reserved. Returns the number of notes assigned.
 */
export function assignTablatureStrings(part: Part): number {
  let tuning: number[] | null = null;
  let assigned = 0;
  for (const measure of part.measures) {
    const changes: StringConfigChange[] = (measure.stringConfigs ?? [])
      .map((config) => ({
        beat: configBeat(config),
        config: config.config,
        graceIndex: config.position?.graceIndex,
      }))
      .sort((left, right) => {
        const beatOrder = left.beat - right.beat;
        if (beatOrder !== 0) return beatOrder;
        if (left.graceIndex === undefined) return right.graceIndex === undefined ? 0 : -1;
        if (right.graceIndex === undefined) return 1;
        return right.graceIndex - left.graceIndex;
      });
    const tuningAt = (beat: number): number[] | null => {
      let active = tuning;
      for (const change of changes) {
        if (change.beat < beat - 1e-9 || (Math.abs(change.beat - beat) <= 1e-9 && change.graceIndex === undefined)) {
          active = change.config.strings.map((s) => pitchToMidi(s.pitch as Note["pitch"]));
        }
      }
      return active;
    };
    for (const sequence of measure.sequences) {
      walkTimedContent(sequence.content, 0, 1, (event, beat) => {
        const notes = event.notes ?? [];
        const pending = notes.filter((n) => !n.tab);
        if (pending.length === 0) return;
        const activeTuning = tuningAt(beat);
        if (!activeTuning) return;
        const occupied = new Set(notes.flatMap((n) => (n.tab ? [n.tab.string] : [])));
        const strings = assignChordStrings(
          pending.map((n) => pitchToMidi(n.pitch)),
          activeTuning,
          occupied,
        );
        pending.forEach((note, i) => {
          const string = strings[i];
          if (string == null) return;
          note.tab = { string };
          assigned++;
        });
      });
    }
    const finalChange = changes[changes.length - 1];
    if (finalChange) {
      tuning = finalChange.config.strings.map((s) => pitchToMidi(s.pitch as Note["pitch"]));
    }
  }
  return assigned;
}
