/**
 * Instrument changes at the start of a bar, on native MNX performers.
 *
 * A player who doubles is a switching performer: each instrument (or each
 * tuning of one instrument, such as a horn crook) is its own part, and the
 * performer's `instrumentChanges` say which part plays from each bar.
 */
import {
  isSwitchingPerformer,
  locateInstrumentChanges,
  resolvePartDisplayNames,
  switchingPerformerOfPart,
  type Part,
  type Score,
  type Transposition,
} from "@viritura/core";
import type { SelectionState } from "../store/selectionStore";
import { resolveSelectionScope } from "../store/selectionUtils";
import { buildPartTransposition, getCatalogInstrument, type CatalogInstrument } from "../score/InstrumentCatalog";
import { createCatalogPart, persistedPartNames } from "../score/catalogPart";
import { nextUniquePartId } from "../score/instrumentMutations";
import { activePerformerPartIndex } from "../score/performerActivePart";
import {
  addPerformerPart,
  openingPart,
  performersOnSharedStaves,
  removePerformerChangeAtBar,
  restMeasure,
  setPerformerPartAtBar,
} from "../score/performerMutations";

export interface BarInstrumentTarget {
  partIndex: number;
  measureIndex: number;
}

export interface BarChangeResult {
  score: Score;
  error?: string;
}

/** A part the selected player can switch to, as listed by the change dialog. */
export interface PerformerChoice {
  partIndex: number;
  displayName: string;
  active: boolean;
  /** Why the player cannot switch to this part here, if it is not allowed. */
  blocked?: string;
}

export function resolveBarInstrumentTarget(score: Score | null, selection: SelectionState): BarInstrumentTarget | null {
  if (!score) return null;
  const scope = resolveSelectionScope(selection, score);
  if (!scope || scope.startPart !== scope.endPart || scope.startMeasure !== scope.endMeasure) return null;
  if (!score.parts[scope.startPart]?.measures[scope.startMeasure]) return null;
  return { partIndex: scope.startPart, measureIndex: scope.startMeasure };
}

/** The part the selected player plays at the start of the target bar. */
export function activeBarPartIndex(score: Score, target: BarInstrumentTarget): number {
  const partId = score.parts[target.partIndex]?.id;
  const performer = playerPerformer(score, partId);
  if (!performer || isSwitchingPerformer(performer) || partId === undefined) {
    return activePerformerPartIndex(score, target.partIndex, target.measureIndex);
  }
  const opening = openingPart(score, performer, partId);
  return score.parts.findIndex((part) => part.id === opening);
}

function isUnpitched(part: Part): boolean {
  const instrumentId = part._x?.viritura?.instrumentId;
  const instrument = instrumentId ? getCatalogInstrument(instrumentId) : undefined;
  return !!part.kit || !!instrument?.kit || instrument?.unpitchedDrum !== undefined;
}

const STAVES_MESSAGE =
  "A mid-piece change must keep the same number of staves. Add a separate part for this instrument.";
const PITCHED_MESSAGE =
  "Percussion-map changes need separate source parts; this command currently supports pitched instruments.";

export function instrumentChangeCompatibility(part: Part, instrument: CatalogInstrument): string | undefined {
  if ((part.staves ?? 1) !== instrument.staves) return STAVES_MESSAGE;
  if (isUnpitched(part) || instrument.kit || instrument.unpitchedDrum !== undefined) return PITCHED_MESSAGE;
  return undefined;
}

function partChangeCompatibility(active: Part, candidate: Part): string | undefined {
  if ((active.staves ?? 1) !== (candidate.staves ?? 1)) return STAVES_MESSAGE;
  if (isUnpitched(active) || isUnpitched(candidate)) return PITCHED_MESSAGE;
  return undefined;
}

/**
 * The performer whose parts the selected player can switch between: its
 * switching performer, or a doubling whose parts share a staff but has no
 * changes yet (for example after switching back to the opening part).
 * Performers on separate staves without changes play their parts together.
 */
function playerPerformer(score: Score, partId: string | undefined) {
  if (partId === undefined) return undefined;
  return (
    switchingPerformerOfPart(score, partId) ??
    performersOnSharedStaves(score).find((performer) => performer.parts.includes(partId))
  );
}

/** The selected player's parts: its performer's parts, or just the selected part. */
export function performerChoices(score: Score, target: BarInstrumentTarget): PerformerChoice[] {
  const activeIndex = activeBarPartIndex(score, target);
  const active = score.parts[activeIndex]!;
  const performer = playerPerformer(score, score.parts[target.partIndex]?.id);
  const indices = performer
    ? performer.parts.flatMap((id) => {
        const index = score.parts.findIndex((part) => part.id === id);
        return index >= 0 ? [index] : [];
      })
    : [target.partIndex];
  const names = resolvePartDisplayNames(score.parts);
  return indices.map((partIndex) => {
    const blocked = partIndex === activeIndex ? undefined : partChangeCompatibility(active, score.parts[partIndex]!);
    return {
      partIndex,
      displayName: names[partIndex]?.displayName ?? score.parts[partIndex]!.name,
      active: partIndex === activeIndex,
      ...(blocked ? { blocked } : {}),
    };
  });
}

function barChanges(score: Score, target: BarInstrumentTarget) {
  const performer = switchingPerformerOfPart(score, score.parts[target.partIndex]?.id);
  if (!performer) return [];
  return locateInstrumentChanges(score, performer).filter((change) => change.measureIndex === target.measureIndex);
}

/** Whether the selected player has an instrument change at the start of the target bar (not the piece's start). */
export function hasBarChange(score: Score, target: BarInstrumentTarget): boolean {
  return target.measureIndex > 0 && barChanges(score, target).some((change) => change.position[0] === 0);
}

function withPartId(score: Score, partIndex: number): Score {
  if (score.parts[partIndex]?.id !== undefined) return score;
  const parts = [...score.parts];
  parts[partIndex] = { ...parts[partIndex]!, id: nextUniquePartId(score) };
  return { ...score, parts };
}

/** Make the selected player play `targetPartIndex` from the start of the target bar. */
export function switchToPart(input: Score, target: BarInstrumentTarget, targetPartIndex: number): BarChangeResult {
  if (barChanges(input, target).some((change) => change.position[0] !== 0)) {
    return { score: input, error: "This bar already has a change partway through it. Remove it before adding one." };
  }
  const activeIndex = activeBarPartIndex(input, target);
  if (targetPartIndex === activeIndex) return { score: input, error: "The player already plays this instrument here." };
  const candidate = input.parts[targetPartIndex];
  if (!candidate) return { score: input, error: "The instrument's part no longer exists." };
  const blocked = partChangeCompatibility(input.parts[activeIndex]!, candidate);
  if (blocked) return { score: input, error: blocked };
  const withIds = withPartId(withPartId(input, target.partIndex), targetPartIndex);
  const next = setPerformerPartAtBar(
    withIds,
    withIds.parts[target.partIndex]!.id!,
    target.measureIndex,
    withIds.parts[targetPartIndex]!.id!,
  );
  if (next === withIds) return { score: input, error: "This player cannot switch to that instrument here." };
  return { score: next };
}

/** Same tuning: notation preferences such as written-pitch display do not make a different instrument. */
function sameTransposition(a: Transposition | undefined, b: Transposition | undefined): boolean {
  return (
    (a?.interval.halfSteps ?? 0) === (b?.interval.halfSteps ?? 0) &&
    (a?.interval.staffDistance ?? 0) === (b?.interval.staffDistance ?? 0)
  );
}

/**
 * The player's part for this instrument identity and tuning, if it already
 * has one. A part without a catalog identity (as imported) matches by name.
 */
function matchingPart(
  score: Score,
  target: BarInstrumentTarget,
  instrument: Pick<CatalogInstrument, "id" | "name">,
  transposition: Transposition | undefined,
): number | undefined {
  return performerChoices(score, target).find(({ partIndex }) => {
    const part = score.parts[partIndex]!;
    const instrumentId = part._x?.viritura?.instrumentId;
    const same = instrumentId === undefined ? part.name === instrument.name : instrumentId === instrument.id;
    return same && sameTransposition(part.transposition, transposition);
  })?.partIndex;
}

/** Add `part` to the selected player's performer and switch to it at the target bar. */
function addAndSwitch(input: Score, target: BarInstrumentTarget, part: Part): BarChangeResult {
  const score = withPartId(input, target.partIndex);
  const added = addPerformerPart(score, score.parts[target.partIndex]!.id!, part);
  const index = added.parts.findIndex((candidate) => candidate.id === part.id);
  const member = added.parts.findIndex((candidate) => candidate.id === score.parts[target.partIndex]!.id);
  const result = switchToPart(added, { ...target, partIndex: member }, index);
  return result.error ? { score: input, error: result.error } : result;
}

/**
 * Switch the selected player to a catalog instrument at the target bar,
 * reusing its part for that instrument and tuning or adding a new one.
 */
export function switchToInstrument(
  score: Score,
  target: BarInstrumentTarget,
  instrument: CatalogInstrument,
): BarChangeResult {
  const active = score.parts[activeBarPartIndex(score, target)]!;
  const blocked = instrumentChangeCompatibility(active, instrument);
  if (blocked) return { score, error: blocked };
  const transposition = instrument.transposition && buildPartTransposition(instrument.transposition);
  const existing = matchingPart(score, target, instrument, transposition);
  if (existing !== undefined) return switchToPart(score, target, existing);
  const { part } = createCatalogPart(
    instrument,
    nextUniquePartId(score),
    persistedPartNames(instrument, { name: instrument.name }),
    score.global.measures.length,
    score.parts.length,
  );
  return addAndSwitch(score, target, part);
}

/**
 * Switch the selected player to another tuning of the instrument it plays at
 * the target bar (for example a horn crook), reusing a part already in that
 * tuning or adding a copy of the active part's setup with the new tuning.
 */
export function switchToTuning(
  score: Score,
  target: BarInstrumentTarget,
  transposition: Transposition | undefined,
): BarChangeResult {
  const active = score.parts[activeBarPartIndex(score, target)]!;
  if (sameTransposition(active.transposition, transposition)) {
    return { score, error: "The player already uses this tuning here." };
  }
  const instrumentId = active._x?.viritura?.instrumentId;
  const existing = instrumentId
    ? matchingPart(score, target, { id: instrumentId, name: active.name }, transposition)
    : undefined;
  if (existing !== undefined) return switchToPart(score, target, existing);
  const { id: _id, transposition: _previous, measures, ...setup } = active;
  const part: Part = {
    ...setup,
    id: nextUniquePartId(score),
    ...(transposition ? { transposition } : {}),
    measures: measures.map((measure, index) => restMeasure(active, index === 0 ? measure : undefined)),
  };
  return addAndSwitch(score, target, part);
}

export function removeBarInstrumentChange(score: Score, target: BarInstrumentTarget): BarChangeResult {
  const partId = score.parts[target.partIndex]?.id;
  if (!partId || !hasBarChange(score, target)) {
    return { score, error: "There is no instrument change at the start of this bar." };
  }
  return { score: removePerformerChangeAtBar(score, partId, target.measureIndex) };
}
