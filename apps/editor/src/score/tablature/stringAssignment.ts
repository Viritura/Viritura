import type { Note, Part, PositionedStringConfig } from "@viritura/core";
import { pitchToMidi, walkSequenceEvents } from "@viritura/core";

/** Highest fret the automatic assignment will use. */
const MAX_FRET = 24;
/** Fretted spans wider than this many frets are penalized as hard stretches. */
const COMFORTABLE_SPAN = 4;

interface Placement {
  strings: (number | null)[];
  placed: number;
  cost: number;
}

function placementCost(frets: readonly number[]): number {
  const fretted = frets.filter((f) => f > 0);
  const span = fretted.length > 0 ? Math.max(...fretted) - Math.min(...fretted) : 0;
  return frets.reduce((sum, f) => sum + f, 0) + Math.max(0, span - COMFORTABLE_SPAN) * 10;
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
  let best: Placement = { strings: pitches.map(() => null), placed: 0, cost: Infinity };
  const chosen: (number | null)[] = [];
  const frets: number[] = [];
  const used = new Set(occupied);
  const visit = (i: number): void => {
    if (i === pitches.length) {
      const placed = chosen.filter((s) => s !== null).length;
      const cost = placementCost(frets);
      if (placed > best.placed || (placed === best.placed && cost < best.cost)) {
        best = { strings: [...chosen], placed, cost };
      }
      return;
    }
    openStrings.forEach((open, index) => {
      const fret = pitches[i]! - open;
      const string = index + 1;
      if (fret < 0 || fret > MAX_FRET || used.has(string)) return;
      used.add(string);
      chosen.push(string);
      frets.push(fret);
      visit(i + 1);
      frets.pop();
      chosen.pop();
      used.delete(string);
    });
    chosen.push(null);
    visit(i + 1);
    chosen.pop();
  };
  visit(0);
  return best.strings;
}

function barStartConfig(
  configs: readonly PositionedStringConfig[] | undefined,
): PositionedStringConfig["config"] | undefined {
  if (!configs?.length) return undefined;
  return (configs.find((c) => !c.position || c.position.fraction[0] === 0) ?? configs[0])!.config;
}

/**
 * Give every pitched note without tablature a string, using the tuning in
 * effect at the start of its measure. Notes that already carry `tab` are kept
 * and their strings are reserved. Returns the number of notes assigned.
 */
export function assignTablatureStrings(part: Part): number {
  let tuning: number[] | null = null;
  let assigned = 0;
  for (const measure of part.measures) {
    const config = barStartConfig(measure.stringConfigs);
    if (config) tuning = config.strings.map((s) => pitchToMidi(s.pitch as Note["pitch"]));
    if (!tuning) continue;
    for (const sequence of measure.sequences) {
      for (const { event } of walkSequenceEvents(sequence.content)) {
        const notes = event.notes ?? [];
        const pending = notes.filter((n) => !n.tab);
        if (pending.length === 0) continue;
        const occupied = new Set(notes.flatMap((n) => (n.tab ? [n.tab.string] : [])));
        const strings = assignChordStrings(
          pending.map((n) => pitchToMidi(n.pitch)),
          tuning,
          occupied,
        );
        pending.forEach((note, i) => {
          const string = strings[i];
          if (string == null) return;
          note.tab = { string };
          assigned++;
        });
      }
    }
  }
  return assigned;
}
