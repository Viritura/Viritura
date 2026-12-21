import {
  activePerformerPart,
  isSwitchingPerformer,
  locateInstrumentChanges,
  type DiagnosticCollector,
  type Part,
  type PartMeasure,
  type Performer,
  type Score,
} from "@viritura/core";
import type { ExportPart, ExportSelection, PartPlan, PlanInstrumentChange } from "./types";
import { includesSequence } from "./selection";

function sameStaves(a: ExportPart, b: ExportPart): boolean {
  return [...a.staves.keys()].sort().join() === [...b.staves.keys()].sort().join();
}

function join<T>(a: T[] | undefined, b: T[] | undefined): T[] | undefined {
  return b?.length ? [...(a ?? []), ...b] : a;
}

/**
 * The measure a switching performer plays: the measure of the part active at
 * the bar start, plus the content of any part it switches to within the bar.
 * Incoming parts keep their own voices so their leading rests do not collide.
 */
function performerMeasure(
  score: Score,
  performer: Performer,
  members: Map<string, ExportPart>,
  initial: ExportPart,
  mi: number,
): { measure: PartMeasure; midMeasure: boolean } {
  const primary = members.get(activePerformerPart(score, performer, mi) ?? "") ?? initial;
  const measure: PartMeasure = { ...primary.part.measures[mi]! };
  measure.sequences = measure.sequences.filter((sequence) => includesSequence(primary, sequence));
  const incoming = new Set(
    locateInstrumentChanges(score, performer)
      .filter((change) => change.measureIndex === mi && change.position[0] !== 0 && change.part !== primary.part.id)
      .map((change) => change.part),
  );
  for (const id of incoming) {
    const member = members.get(id);
    const other = member?.part.measures[mi];
    if (!member || !other) continue;
    measure.sequences = [
      ...measure.sequences,
      ...other.sequences
        .filter((sequence) => includesSequence(member, sequence))
        .map((sequence) => ({ ...sequence, voice: `${sequence.voice ?? "1"}:${id}` })),
    ];
    measure.beams = join(measure.beams, other.beams);
    measure.dynamics = join(measure.dynamics, other.dynamics);
    measure.ottavas = join(measure.ottavas, other.ottavas);
    measure.pedals = join(measure.pedals, other.pedals);
    measure.expressions = join(measure.expressions, other.expressions);
  }
  return { measure, midMeasure: incoming.size > 0 };
}

function combinePerformer(
  score: Score,
  performer: Performer,
  parts: ExportPart[],
  diagnostics: DiagnosticCollector,
): ExportPart[] {
  const located = locateInstrumentChanges(score, performer);
  const selected = parts.filter((part) => part.part.id !== undefined && performer.parts.includes(part.part.id));
  const members = new Map(selected.map((part) => [part.part.id!, part]));
  const initial = members.get(located[0]?.part ?? "");
  if (
    !initial ||
    members.size < 2 ||
    located.some((change) => !members.has(change.part)) ||
    selected.some((part) => !sameStaves(part, initial))
  )
    return parts;
  let midMeasure = false;
  const measures = score.global.measures.map((_, mi) => {
    const merged = performerMeasure(score, performer, members, initial, mi);
    midMeasure ||= merged.midMeasure;
    return merged.measure;
  });
  if (midMeasure)
    diagnostics.info(
      `/parts/${initial.sourceIndex}`,
      "A mid-measure instrument change exports the incoming instrument's notes as additional voices in that measure.",
      "musicxml-mid-measure-instrument-change",
    );
  const combined: ExportPart = {
    ...initial,
    part: { ...initial.part, measures },
    members: performer.parts.flatMap((id) => members.get(id)?.part ?? []),
    performer,
    sources: [...initial.staves.keys()].map((staff) => ({ part: initial.part.id!, staff })),
    nameVisible: selected.some((part) => part.nameVisible),
    abbreviationVisible: selected.some((part) => part.abbreviationVisible),
  };
  const first = parts.findIndex((part) => selected.includes(part));
  return parts.flatMap((part, i) => (i === first ? [combined] : selected.includes(part) ? [] : [part]));
}

/**
 * Exports each switching performer whose selected parts share the same staves
 * as one MusicXML part, with one score instrument per MNX part. Other parts,
 * including those of performers that play simultaneously, stay separate.
 */
export function combinePerformers(
  score: Score,
  selection: ExportSelection,
  diagnostics: DiagnosticCollector,
): ExportSelection {
  let parts = selection.parts;
  for (const performer of score.performers ?? []) {
    if (isSwitchingPerformer(performer)) parts = combinePerformer(score, performer, parts, diagnostics);
  }
  return { ...selection, parts: parts.map((part, i) => ({ ...part, xmlId: `P${i + 1}` })) };
}

export function planInstrumentChanges(
  score: Score,
  selection: ExportPart,
): Pick<PartPlan, "initialPart" | "instrumentChanges"> {
  const initialPart = selection.members[0]!;
  if (!selection.performer) return { initialPart, instrumentChanges: [] };
  const byId = new Map(selection.members.map((part) => [part.id, part]));
  const located = locateInstrumentChanges(score, selection.performer);
  let previous = byId.get(located[0]?.part) ?? initialPart;
  const instrumentChanges: PlanInstrumentChange[] = [];
  for (const change of located.slice(1)) {
    const part = byId.get(change.part);
    if (!part || part === previous) continue;
    instrumentChanges.push({ measureIndex: change.measureIndex, position: change.position, previous, part });
    previous = part;
  }
  return { initialPart: byId.get(located[0]?.part) ?? initialPart, instrumentChanges };
}

/** The instrument name shown where a performer picks up another part, unless hidden. */
export function changeLabel(score: Score, change: PlanInstrumentChange): string | undefined {
  const override = change.part.measures[change.measureIndex]?.condensingLabels?.find((label) => label.slot === "entry");
  if (override?.hidden ?? score.instrumentChangeStyle?.showChangeLabel === false) return undefined;
  return override?.text ?? change.part.name;
}

export function performerPartName(selected: ExportPart): Pick<Part, "name" | "shortName"> {
  const { performer, part } = selected;
  return {
    name: performer?.name ?? part.name,
    shortName: performer?.shortName ?? (performer?.name ? undefined : part.shortName),
  };
}
