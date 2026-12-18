/** Find the rests in one MNX part that are long enough to turn a page in. */

interface MnxEvent {
  notes?: unknown[];
  content?: MnxEvent[];
}

interface MnxDocument {
  global: {
    measures: {
      id: string;
      time?: { count: number; unit: number };
      tempos?: { bpm: number; value: { base: string; dots?: number } }[];
    }[];
  };
  parts: { id: string; measures: { sequences?: { content?: MnxEvent[] }[] }[] }[];
}

export interface RestRun {
  /** Zero-based global measure indices, inclusive. */
  readonly first: number;
  readonly last: number;
  readonly seconds: number;
}

const QUARTERS_PER_BASE: Record<string, number> = {
  whole: 4,
  half: 2,
  quarter: 1,
  eighth: 0.5,
  "16th": 0.25,
};

function plays(events: MnxEvent[] = []): boolean {
  return events.some((event) => (event.notes?.length ?? 0) > 0 || plays(event.content));
}

/**
 * Whole bars of silence, timed at the marked tempo. A rest that opens the
 * piece is not a turn, so runs starting at the first bar are skipped.
 */
export function restRuns(doc: MnxDocument, partId: string, minimumSeconds: number): RestRun[] {
  const part = doc.parts.find((candidate) => candidate.id === partId);
  if (!part) throw new Error(`No part ${partId}`);
  let quartersPerBar = 4;
  let secondsPerQuarter = 0.5;
  const runs: RestRun[] = [];
  let current: { first: number; seconds: number } | undefined;
  doc.global.measures.forEach((measure, index) => {
    if (measure.time) quartersPerBar = (measure.time.count * 4) / measure.time.unit;
    const tempo = measure.tempos?.[0];
    if (tempo) {
      const base = (QUARTERS_PER_BASE[tempo.value.base] ?? 1) * (2 - 0.5 ** (tempo.value.dots ?? 0));
      secondsPerQuarter = 60 / (tempo.bpm * base);
    }
    if (plays(part.measures[index]?.sequences?.flatMap((sequence) => sequence.content ?? []))) {
      if (current && current.first > 0 && current.seconds >= minimumSeconds - 1e-6) {
        runs.push({ first: current.first, last: index - 1, seconds: current.seconds });
      }
      current = undefined;
      return;
    }
    current ??= { first: index, seconds: 0 };
    current.seconds += quartersPerBar * secondsPerQuarter;
  });
  return runs;
}

export type { MnxDocument };
