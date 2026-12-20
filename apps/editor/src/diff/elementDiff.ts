import type { DisplayList } from "@viritura/renderer";
import { compareBeamInk } from "./beamInk";
import { EVENT_TAG, indexInk, type InkMark } from "./notationInk";
import { deepEqual, type DiffNode, type MnxDocument, type MnxEvent, type MnxNote } from "./semanticDiffHelpers";

type Side = "original" | "modified";
type InkIndex = ReturnType<typeof indexInk>;

export interface NotationDiff {
  marks: Map<number, InkMark[]>;
  unmatched: Set<number>;
  matched: Set<number>;
}

interface ElementSide extends NotationDiff {
  document: MnxDocument;
  events: Map<string, Map<string, InkMark[]>>;
  ink: InkIndex;
}

interface EventTarget {
  event: MnxEvent;
  note?: MnxNote;
  noteIndex?: number;
  id: string;
  measure: number;
}

const PART_MEASURE = /^parts\[(\d+)\]\.measures\[(\d+)\]$/;
const EVENT_PATH = /^parts\[(\d+)\]\.measures\[(\d+)\]\.sequences\[(\d+)\]\.content\[(\d+)\](?:\.notes\[(\d+)\])?$/;

function createSide(document: MnxDocument, ink: InkIndex, marks: Map<number, InkMark[]>): ElementSide {
  const events = new Map<string, Map<string, InkMark[]>>();
  for (const [id, commands] of ink) {
    const match = id.match(EVENT_TAG);
    if (!match?.[1]) continue;
    const event = events.get(match[1]) ?? new Map<string, InkMark[]>();
    event.set(
      match[3] ?? "",
      commands.map((command) => ({ command })),
    );
    events.set(match[1], event);
  }
  return { document, events, ink, marks, unmatched: new Set(), matched: new Set(marks.keys()) };
}

function eventTarget(path: string | undefined, side: ElementSide): EventTarget | undefined {
  const match = path?.match(EVENT_PATH);
  if (!match) return undefined;
  const [, p, m, s, e, n] = match;
  const event = side.document.parts?.[Number(p)]?.measures[Number(m)]?.sequences?.[Number(s)]?.content[Number(e)];
  if (!event) return undefined;
  const prefix = `p${p}/m${m}/s${s}/`;
  const suffix = event.id?.replaceAll("/", "_");
  const id =
    suffix === undefined && side.events.has(`${prefix}__auto_m${m}_v${s}_e${e}`)
      ? `${prefix}__auto_m${m}_v${s}_e${e}`
      : `${prefix}${suffix ?? `e${e}`}`;
  const noteIndex = n === undefined ? undefined : Number(n);
  return {
    id,
    event,
    measure: Number(m),
    noteIndex,
    note: noteIndex === undefined ? undefined : event.notes?.[noteIndex],
  };
}

function addMarks(side: ElementSide, target: EventTarget, marks: readonly InkMark[]): boolean {
  if (marks.length === 0) return false;
  const list = side.marks.get(target.measure);
  if (list) list.push(...marks);
  else side.marks.set(target.measure, [...marks]);
  return true;
}

function eventMarks(side: ElementSide, target: EventTarget, select: (suffix: string) => boolean): InkMark[] {
  return [...(side.events.get(target.id) ?? [])].flatMap(([suffix, marks]) => (select(suffix) ? marks : []));
}

function articulationMarks(side: ElementSide, target: EventTarget, other: EventTarget | undefined): InkMark[] {
  const markings = Object.entries(target.event.markings ?? {});
  const otherMarkings = new Map(Object.entries(other?.event.markings ?? {}));
  const changed = markings.filter(([key, value]) => !deepEqual(value, otherMarkings.get(key)));
  return eventMarks(
    side,
    target,
    (suffix) =>
      suffix.startsWith("art-") &&
      suffix
        .slice(4)
        .split(".")
        .some((name) => changed.some(([key]) => key === name)),
  );
}

function tieMarks(side: ElementSide, target: EventTarget, other: EventTarget | undefined): InkMark[] {
  const ties = Array.isArray(target.note?.ties) ? target.note.ties : [];
  const otherTies = Array.isArray(other?.note?.ties) ? other.note.ties : [];
  const source = target.note?.id?.replaceAll("/", "_");
  if (!source) return [];
  return ties.flatMap((tie: unknown) => {
    if (otherTies.some((candidate: unknown) => deepEqual(candidate, tie))) return [];
    if (!tie || typeof tie !== "object") return [];
    const end = "target" in tie && typeof tie.target === "string" ? tie.target.replaceAll("/", "_") : "lv";
    return ["", "/lh", "/rh"].flatMap((fragment) =>
      (side.ink.get(`tie/${source}/${end}${fragment}`) ?? []).map((command) => ({ command })),
    );
  });
}

function noteMarkings(note: MnxNote | undefined): Record<string, unknown> {
  const markings = note?.markings;
  return markings && typeof markings === "object" ? (markings as Record<string, unknown>) : {};
}

function noteMarks(side: ElementSide, target: EventTarget, other: EventTarget | undefined): InkMark[] {
  const n = target.noteIndex;
  const a = target.note;
  const b = other?.note;
  if (n === undefined || !a) return [];
  const markings = noteMarkings(a);
  const otherMarkings = noteMarkings(b);
  const changedMarkings = new Set(
    [...Object.keys(markings), ...Object.keys(otherMarkings)].filter(
      (key) => !deepEqual(markings[key], otherMarkings[key]),
    ),
  );
  // Note enclosures are drawn under the notehead's own element id.
  const heads =
    !b ||
    changedMarkings.has("enclosure") ||
    !deepEqual([a.pitch, a.notehead, a.written, a.staff], [b.pitch, b.notehead, b.written, b.staff]);
  const accidental =
    !b || !deepEqual([a.pitch.alter, a.accidentalDisplay, a.written], [b.pitch.alter, b.accidentalDisplay, b.written]);
  const head = `n${n}`;
  return [
    ...eventMarks(
      side,
      target,
      (suffix) =>
        (heads && suffix === head) ||
        (accidental && suffix === `acc${n}`) ||
        (suffix.startsWith(`${head}/`) && (!b || changedMarkings.has(suffix.slice(head.length + 1)))),
    ),
    ...tieMarks(side, target, other),
  ];
}

function changedEventMarks(side: ElementSide, target: EventTarget, other: EventTarget | undefined): InkMark[] {
  if (target.noteIndex !== undefined) return noteMarks(side, target, other);
  const a = target.event;
  const b = other?.event;
  const baseChanged = !b || a.duration?.base !== b.duration?.base;
  const dotsChanged = !b || a.duration?.dots !== b.duration?.dots;
  const restChanged = !b || !deepEqual(a.rest, b.rest);
  const glyphs = eventMarks(side, target, (suffix) => {
    if (suffix === "") return a.rest !== undefined && (baseChanged || dotsChanged || restChanged);
    if (/^n\d+$/.test(suffix)) return baseChanged || restChanged;
    if (/^n\d+\//.test(suffix)) return !b;
    if (/^acc\d+$/.test(suffix)) return !b;
    if (suffix.startsWith("flag")) return baseChanged;
    return suffix.startsWith("dot") && dotsChanged;
  });
  return [
    ...glyphs.filter(({ command }) => command.type !== "DrawLine"),
    ...articulationMarks(side, target, other),
    ...(!b ? (a.notes ?? []).flatMap((note) => tieMarks(side, { ...target, note }, undefined)) : []),
  ];
}

function pathFor(node: DiffNode, side: Side): string | undefined {
  return side === "original"
    ? (node.beforePath ?? (node.type !== "added" ? node.path : undefined))
    : (node.afterPath ?? (node.type !== "removed" ? node.path : undefined));
}

function markMeasure(measures: Set<number>, path: string | undefined): void {
  const index = path?.match(/^(?:parts\[\d+\]|global)\.measures\[(\d+)\]/)?.[1];
  if (index !== undefined) measures.add(Number(index));
}

function beamOnlyMeasureChange(
  side: ElementSide,
  beforePath: string | undefined,
  other: ElementSide,
  afterPath: string | undefined,
  beamMarks: ReturnType<typeof compareBeamInk>,
) {
  const a = beforePath?.match(PART_MEASURE);
  const b = afterPath?.match(PART_MEASURE);
  if (!a || !b) return false;
  if (
    !beamMarks.original.partMeasures.has(`p${a[1]}/m${a[2]}`) &&
    !beamMarks.modified.partMeasures.has(`p${b[1]}/m${b[2]}`)
  )
    return false;
  const before = side.document.parts?.[Number(a[1])]?.measures[Number(a[2])];
  const after = other.document.parts?.[Number(b[1])]?.measures[Number(b[2])];
  if (!before || !after) return false;
  const { beams: oldBeams, sequences: _oldSequences, ...oldFields } = before;
  const { beams: newBeams, sequences: _newSequences, ...newFields } = after;
  return !deepEqual(oldBeams, newBeams) && deepEqual(oldFields, newFields);
}

export function computeElementDiff(
  tree: DiffNode,
  before: MnxDocument,
  after: MnxDocument,
  original: DisplayList | null,
  modified: DisplayList | null,
): Record<Side, NotationDiff> {
  const originalInk = indexInk(original);
  const modifiedInk = indexInk(modified);
  const beamMarks = compareBeamInk(original, modified, originalInk, modifiedInk);
  const a = createSide(before, originalInk, beamMarks.original.marks);
  const b = createSide(after, modifiedInk, beamMarks.modified.marks);
  function visit(node: DiffNode) {
    if (node.type === "unchanged") return;
    const beforePath = pathFor(node, "original");
    const afterPath = pathFor(node, "modified");
    if (node.changeKinds?.length || !node.children?.length) {
      const oldEvent = eventTarget(beforePath, a);
      const newEvent = eventTarget(afterPath, b);
      const oldMatch = oldEvent && addMarks(a, oldEvent, changedEventMarks(a, oldEvent, newEvent));
      const newMatch = newEvent && addMarks(b, newEvent, changedEventMarks(b, newEvent, oldEvent));
      const matched = oldMatch || newMatch || beamOnlyMeasureChange(a, beforePath, b, afterPath, beamMarks);
      markMeasure(matched ? a.matched : a.unmatched, beforePath);
      markMeasure(matched ? b.matched : b.unmatched, afterPath);
    }
    node.children?.forEach(visit);
  }
  visit(tree);
  return { original: a, modified: b };
}
