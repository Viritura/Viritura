/**
 * Native MNX performers (root `performers`).
 *
 * A performer is one person playing several parts: a flutist doubling
 * piccolo, a horn player changing crooks, or a percussionist with several
 * instruments. Each part is one instrument with its own identity,
 * transposition, measures, and staves.
 *
 * A performer with `instrumentChanges` plays one part at a time. The first
 * change is at the start of the piece; each later change switches the active
 * part. Encoders guarantee that only the active part has content other than
 * rests, clefs, and staff or string configurations. Without instrument
 * changes, a performer's parts may sound at the same time.
 */
import type { GlobalMeasure, MeasureRhythmicPosition } from "./measure";
import type { Score } from "./score";

/** Score-wide defaults for generated instrument-change labels (root `_x.viritura.instrumentChangeStyle`). */
export interface InstrumentChangeStyle {
  showChangeLabel?: boolean;
  showAdvanceReminder?: boolean;
}

/** The point at which a performer starts playing one of its parts (MNX `instrument-change`). */
export interface InstrumentChange {
  location: MeasureRhythmicPosition;
  /** ID of the part that becomes active; one of the performer's `parts`. */
  part: string;
}

/** One person playing two or more parts (MNX `performer`). */
export interface Performer {
  id?: string;
  name?: string;
  shortName?: string;
  /** IDs of the parts this performer plays: at least two, without duplicates. */
  parts: string[];
  /** Which part is active and where the performer switches; at least two when present. */
  instrumentChanges?: InstrumentChange[];
  /** Shows or hides the label at each of this performer's changes (`_x.viritura`); absent follows the house style. */
  showChangeLabel?: boolean;
  /** Shows or hides the advance reminder before each change (`_x.viritura`); absent follows the house style. */
  showAdvanceReminder?: boolean;
  /** Name used at each switch, superseding saved entry templates and instrument text. */
  changeLabelName?: "long" | "short";
  /** Legacy text at each switch; `{instrument}` inserts the incoming instrument name. */
  changeLabelTemplate?: string;
  /** Text before each switch; `{instrument}` inserts the abbreviated incoming instrument name. */
  changeReminderTemplate?: string;
}

/** An instrument change resolved to a global measure index. */
export interface LocatedInstrumentChange {
  index: number;
  measureIndex: number;
  position: [number, number];
  part: string;
}

const MEASURE_START: [number, number] = [0, 1];

function comparePositions(a: readonly [number, number], b: readonly [number, number]): number {
  return a[0] * b[1] - b[0] * a[1];
}

function measureIndexById(measures: readonly GlobalMeasure[]): Map<string, number> {
  const indices = new Map<string, number>();
  measures.forEach((measure, index) => {
    if (measure.id !== undefined) indices.set(measure.id, index);
  });
  return indices;
}

/** True when the performer plays one part at a time. */
export function isSwitchingPerformer(performer: Performer): boolean {
  return (performer.instrumentChanges?.length ?? 0) > 0;
}

/** The performers that list `partId`, switching performers first. */
export function performersOfPart(score: Pick<Score, "performers">, partId: string | undefined): Performer[] {
  if (partId === undefined) return [];
  return (score.performers ?? [])
    .filter((performer) => performer.parts.includes(partId))
    .sort((a, b) => Number(isSwitchingPerformer(b)) - Number(isSwitchingPerformer(a)));
}

/** The performer that switches between `partId` and its other parts, if any. */
export function switchingPerformerOfPart(
  score: Pick<Score, "performers">,
  partId: string | undefined,
): Performer | undefined {
  return performersOfPart(score, partId).find(isSwitchingPerformer);
}

/**
 * The performer's instrument changes in musical order, resolved to measure
 * indices. Changes naming an unknown measure are skipped.
 */
export function locateInstrumentChanges(score: Pick<Score, "global">, performer: Performer): LocatedInstrumentChange[] {
  const indices = measureIndexById(score.global.measures);
  const located: LocatedInstrumentChange[] = [];
  (performer.instrumentChanges ?? []).forEach((change, index) => {
    const measureIndex = indices.get(change.location.measure);
    if (measureIndex === undefined) return;
    located.push({
      index,
      measureIndex,
      position: change.location.position?.fraction ?? MEASURE_START,
      part: change.part,
    });
  });
  return located.sort(
    (a, b) => a.measureIndex - b.measureIndex || comparePositions(a.position, b.position) || a.index - b.index,
  );
}

/**
 * The part a switching performer plays at `position` of `measureIndex`.
 * A change takes effect at its own position. Returns `undefined` for a
 * performer without instrument changes.
 */
export function activePerformerPart(
  score: Pick<Score, "global">,
  performer: Performer,
  measureIndex: number,
  position: readonly [number, number] = MEASURE_START,
): string | undefined {
  let active: string | undefined;
  for (const change of locateInstrumentChanges(score, performer)) {
    const before =
      change.measureIndex < measureIndex ||
      (change.measureIndex === measureIndex && comparePositions(change.position, position) <= 0);
    if (!before) break;
    active = change.part;
  }
  return active;
}

/**
 * Whether `partId` may have content at the start of `measureIndex`: always
 * true unless the part belongs to a switching performer that is playing
 * another of its parts there.
 */
export function isPartActiveAt(
  score: Pick<Score, "global" | "performers">,
  partId: string | undefined,
  measureIndex: number,
  position: readonly [number, number] = MEASURE_START,
): boolean {
  const performer = switchingPerformerOfPart(score, partId);
  if (!performer) return true;
  return activePerformerPart(score, performer, measureIndex, position) === partId;
}

/** Drop `partIds` from every performer, removing performers left with fewer than two parts. */
export function removePartsFromPerformers(
  performers: readonly Performer[] | undefined,
  partIds: ReadonlySet<string>,
): Performer[] | undefined {
  if (!performers) return undefined;
  const next = performers.flatMap((performer): Performer[] => {
    if (!performer.parts.some((part) => partIds.has(part))) return [performer];
    const parts = performer.parts.filter((part) => !partIds.has(part));
    if (parts.length < 2) return [];
    const original = performer.instrumentChanges ?? [];
    const changes = collapseInstrumentChanges(original.filter((change) => !partIds.has(change.part)));
    // The first change always marks the start of the piece.
    if (changes[0] && original[0] && changes[0] !== original[0]) {
      changes[0] = { ...changes[0], location: original[0].location };
    }
    const { instrumentChanges: _removed, ...rest } = performer;
    return [{ ...rest, parts, ...(changes.length >= 2 ? { instrumentChanges: changes } : {}) }];
  });
  return next.length > 0 ? next : undefined;
}

/** Remove consecutive changes that re-select the part already active. */
export function collapseInstrumentChanges(changes: readonly InstrumentChange[]): InstrumentChange[] {
  const collapsed: InstrumentChange[] = [];
  for (const change of changes) {
    if (collapsed.at(-1)?.part === change.part) continue;
    collapsed.push(change);
  }
  return collapsed;
}
