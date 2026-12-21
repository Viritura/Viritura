/**
 * Score mutations for native MNX performers.
 *
 * A doubling is a separate part grouped with its host by a `performer`. The
 * editor shows a performer's parts on the host's layout staves, so the parts
 * share every staff node the host appears on. A switching performer plays one
 * part at a time: its `instrumentChanges` say which part is active, and only
 * that part has notes, dynamics, or text in each range. Moving the active
 * part therefore moves the range's measure content between parts, while
 * clefs and staff or string configurations stay with each part because they
 * establish the state in effect when that part becomes active again.
 */
import {
  collapseInstrumentChanges,
  isSwitchingPerformer,
  locateInstrumentChanges,
  removePartsFromPerformers,
  switchingPerformerOfPart,
  performersOfPart,
  type InstrumentChange,
  type LayoutContent,
  type LayoutStaff,
  type Part,
  type PartMeasure,
  type Performer,
  type Score,
  type StaffChange,
  type SystemDefinition,
} from "@viritura/core";

const STATE_KEYS = ["clefs", "staffConfigs", "stringConfigs"] as const;

function stateOf(measure: PartMeasure | undefined): Partial<PartMeasure> {
  const state: Partial<PartMeasure> = {};
  for (const key of STATE_KEYS) {
    if (measure?.[key] !== undefined) Object.assign(state, { [key]: measure[key] });
  }
  return state;
}

function withoutState(measure: PartMeasure): PartMeasure {
  const { clefs, staffConfigs: _staffConfigs, stringConfigs: _stringConfigs, ...content } = measure;
  // Mid-measure clef changes belong to the music that moves.
  const moving = clefs?.filter((clef) => (clef.position?.fraction[0] ?? 0) !== 0);
  return { ...content, ...(moving && moving.length > 0 ? { clefs: moving } : {}) };
}

/** A whole-measure rest on every staff of `part`, keeping the measure's state. */
export function restMeasure(part: Pick<Part, "staves">, keep?: PartMeasure): PartMeasure {
  const staves = part.staves ?? 1;
  return {
    sequences: Array.from({ length: staves }, (_, index) => ({
      content: [],
      fullMeasure: { visualDuration: { base: "whole" as const } },
      ...(staves > 1 ? { staff: index + 1 } : {}),
    })),
    ...stateOf(keep),
  };
}

function moveMeasure(from: Part, to: Part, measureIndex: number): void {
  const source = from.measures[measureIndex];
  const target = to.measures[measureIndex];
  if (!source) return;
  const moved = withoutState(source);
  const targetState = stateOf(target);
  const clefs = [...(targetState.clefs ?? []), ...(moved.clefs ?? [])];
  to.measures[measureIndex] = { ...moved, ...targetState, ...(clefs.length > 0 ? { clefs } : {}) };
  from.measures[measureIndex] = restMeasure(from, source);
}

/** Move measure content in `[start, end)` from one part to another; returns updated parts. */
function moveMeasureRange(parts: readonly Part[], fromId: string, toId: string, start: number, end: number): Part[] {
  if (fromId === toId) return [...parts];
  const fromIndex = parts.findIndex((part) => part.id === fromId);
  const toIndex = parts.findIndex((part) => part.id === toId);
  if (fromIndex < 0 || toIndex < 0) return [...parts];
  const from = { ...parts[fromIndex]!, measures: [...parts[fromIndex]!.measures] };
  const to = { ...parts[toIndex]!, measures: [...parts[toIndex]!.measures] };
  for (let measure = start; measure < Math.min(end, from.measures.length); measure++) moveMeasure(from, to, measure);
  const next = [...parts];
  next[fromIndex] = from;
  next[toIndex] = to;
  return next;
}

function addSourceBesideHost(content: LayoutContent[], hostId: string, partId: string): LayoutContent[] {
  return content.map((node): LayoutContent => {
    if (node.type === "group") return { ...node, content: addSourceBesideHost(node.content, hostId, partId) };
    const host = node.sources.find((source) => source.part === hostId);
    if (!host || node.sources.some((source) => source.part === partId)) return node;
    return {
      ...node,
      sources: [...node.sources, { part: partId, ...(host.staff !== undefined ? { staff: host.staff } : {}) }],
    };
  });
}

function removeSource(content: LayoutContent[], partId: string): LayoutContent[] {
  return content.flatMap((node): LayoutContent[] => {
    if (node.type === "group") {
      const children = removeSource(node.content, partId);
      return children.length > 0 ? [{ ...node, content: children }] : [];
    }
    const sources = node.sources.filter((source) => source.part !== partId);
    return sources.length > 0 ? [{ ...node, sources }] : [];
  });
}

function replacePerformer(score: Score, previous: Performer | undefined, next: Performer): Performer[] {
  const performers = score.performers ?? [];
  return previous ? performers.map((performer) => (performer === previous ? next : performer)) : [...performers, next];
}

function referencesPart(content: readonly LayoutContent[], partId: string): boolean {
  return content.some((node) =>
    node.type === "group" ? referencesPart(node.content, partId) : node.sources.some((s) => s.part === partId),
  );
}

function sharesStaff(content: readonly LayoutContent[], performer: Performer): boolean {
  return content.some((node) =>
    node.type === "group"
      ? sharesStaff(node.content, performer)
      : new Set(node.sources.flatMap((s) => (performer.parts.includes(s.part) ? [s.part] : []))).size > 1,
  );
}

/**
 * The performers shown on shared staves: switching performers, and any
 * performer whose parts already share a staff in one of the score's layouts.
 */
export function performersOnSharedStaves(score: Pick<Score, "performers" | "layouts">): Performer[] {
  return (score.performers ?? []).filter(
    (performer) =>
      isSwitchingPerformer(performer) || (score.layouts ?? []).some((layout) => sharesStaff(layout.content, performer)),
  );
}

/**
 * Put each listed performer's parts on the staves of its first part in each
 * layout, so rebuilt layouts keep showing a doubling on one staff.
 */
export function foldPerformerStaves(score: Score, performers: readonly Performer[]): Score {
  if (performers.length === 0 || !score.layouts) return score;
  return {
    ...score,
    layouts: score.layouts.map((layout) => {
      let content = layout.content;
      for (const performer of performers) {
        const lead = performer.parts.find((id) => referencesPart(content, id));
        if (!lead) continue;
        for (const member of performer.parts) {
          if (member === lead || !referencesPart(content, member)) continue;
          content = addSourceBesideHost(removeSource(content, member), lead, member);
        }
      }
      return content === layout.content ? layout : { ...layout, content };
    }),
  };
}

/**
 * Add `part` as a doubling of `hostPartId`: insert it after the host's
 * performer parts, share the host's layout staves, and create or extend the
 * host's performer. The new part starts silent.
 */
export function addPerformerPart(score: Score, hostPartId: string, part: Part): Score {
  const existing = switchingPerformerOfPart(score, hostPartId) ?? performersOfPart(score, hostPartId)[0];
  const performerParts = existing?.parts ?? [hostPartId];
  const lastIndex = Math.max(...performerParts.map((id) => score.parts.findIndex((candidate) => candidate.id === id)));
  const parts = [...score.parts];
  parts.splice(lastIndex + 1, 0, part);
  const performer: Performer = existing
    ? { ...existing, parts: [...existing.parts, part.id!] }
    : { parts: [hostPartId, part.id!] };
  return {
    ...score,
    parts,
    performers: replacePerformer(score, existing, performer),
    ...(score.layouts
      ? {
          layouts: score.layouts.map((layout) => ({
            ...layout,
            content: addSourceBesideHost(layout.content, hostPartId, part.id!),
          })),
        }
      : {}),
  };
}

function measureLocation(score: Score, measureIndex: number): InstrumentChange["location"] {
  return { measure: score.global.measures[measureIndex]!.id!, position: { fraction: [0, 1] } };
}

/** Assign global measure ids that instrument changes can reference. */
function ensureMeasureIds(score: Score): Score {
  if (score.global.measures.every((measure) => measure.id !== undefined)) return score;
  const used = new Set(score.global.measures.flatMap((measure) => (measure.id ? [measure.id] : [])));
  let next = 1;
  const measures = score.global.measures.map((measure) => {
    if (measure.id !== undefined) return measure;
    while (used.has(`m${next}`)) next++;
    used.add(`m${next}`);
    return { ...measure, id: `m${next}` };
  });
  return { ...score, global: { ...score.global, measures } };
}

function rangeEnd(score: Score, changes: readonly InstrumentChange[], index: number): number {
  const next = changes[index + 1];
  if (!next) return score.global.measures.length;
  return score.global.measures.findIndex((measure) => measure.id === next.location.measure);
}

function hasMusic(part: Part | undefined): boolean {
  return !!part?.measures.some((measure) => measure.sequences.some((sequence) => sequence.content.length > 0));
}

/**
 * The part a performer without changes plays from the start: `memberPartId`
 * unless it is silent and another of the performer's parts holds the music.
 */
export function openingPart(score: Score, performer: Performer, memberPartId: string): string {
  const partOf = (id: string) => score.parts.find((part) => part.id === id);
  if (hasMusic(partOf(memberPartId))) return memberPartId;
  return performer.parts.find((id) => hasMusic(partOf(id))) ?? memberPartId;
}

/**
 * Make the performer of `memberPartId` play `targetPartId` from the start of
 * `measureIndex` until its next change, moving that range's content.
 */
export function setPerformerPartAtBar(
  input: Score,
  memberPartId: string,
  measureIndex: number,
  targetPartId: string,
): Score {
  const score = ensureMeasureIds(input);
  const performer =
    switchingPerformerOfPart(score, memberPartId) ??
    performersOfPart(score, memberPartId).find((candidate) => candidate.parts.includes(targetPartId));
  if (!performer?.parts.includes(targetPartId) || !score.global.measures[measureIndex]) return input;
  const located = locateInstrumentChanges(score, performer);
  const changes: InstrumentChange[] =
    located.length > 0
      ? located.map((change) => performer.instrumentChanges![change.index]!)
      : [{ part: openingPart(score, performer, memberPartId), location: measureLocation(score, 0) }];
  const activeIndex =
    located.length > 0 ? located.filter((change) => change.measureIndex <= measureIndex).length - 1 : 0;
  const active = changes[Math.max(0, activeIndex)]!;
  const activeMeasure = located.length > 0 ? located[activeIndex]?.measureIndex : 0;
  const atBar = activeMeasure === measureIndex && (located[activeIndex]?.position[0] ?? 0) === 0;
  const end = rangeEnd(score, changes, Math.max(0, activeIndex));
  const parts = moveMeasureRange(score.parts, active.part, targetPartId, measureIndex, end);
  const change: InstrumentChange = { part: targetPartId, location: measureLocation(score, measureIndex) };
  const updated = atBar
    ? changes.map((entry) => (entry === active ? change : entry))
    : [...changes.slice(0, activeIndex + 1), change, ...changes.slice(activeIndex + 1)];
  return withChanges(score, parts, performer, updated);
}

/** Remove the change at the start of `measureIndex`; the previous part resumes and takes the range's content. */
export function removePerformerChangeAtBar(input: Score, memberPartId: string, measureIndex: number): Score {
  const score = ensureMeasureIds(input);
  const performer = switchingPerformerOfPart(score, memberPartId);
  if (!performer) return input;
  const located = locateInstrumentChanges(score, performer);
  const index = located.findIndex((change) => change.measureIndex === measureIndex && change.position[0] === 0);
  if (index <= 0) return input;
  const changes = located.map((change) => performer.instrumentChanges![change.index]!);
  const parts = moveMeasureRange(
    score.parts,
    changes[index]!.part,
    changes[index - 1]!.part,
    measureIndex,
    rangeEnd(score, changes, index),
  );
  return withChanges(
    score,
    parts,
    performer,
    changes.filter((_, changeIndex) => changeIndex !== index),
  );
}

function withChanges(score: Score, parts: Part[], performer: Performer, changes: InstrumentChange[]): Score {
  const collapsed = collapseInstrumentChanges(changes);
  const { instrumentChanges: _previous, ...rest } = performer;
  const next: Performer = { ...rest, ...(collapsed.length >= 2 ? { instrumentChanges: collapsed } : {}) };
  return sharePerformerStaves({ ...score, parts, performers: replacePerformer(score, performer, next) }, next);
}

function routesOnlyPerformer(change: StaffChange, performer: Performer): boolean {
  return change.sources.length > 0 && change.sources.every((source) => performer.parts.includes(source.part));
}

/** Drop authored staff changes that only route between the performer's parts. */
function withoutPerformerStaffChanges(score: Score, performer: Performer): Score {
  if (!score.scores) return score;
  const routed = (system: SystemDefinition) =>
    system.staffChanges?.some((change) => routesOnlyPerformer(change, performer));
  if (!score.scores.some((definition) => definition.pages?.some((page) => page.systems.some(routed)))) return score;
  return {
    ...score,
    scores: score.scores.map((definition) => ({
      ...definition,
      ...(definition.pages
        ? {
            pages: definition.pages.map((page) => ({
              ...page,
              systems: page.systems.map((system) => {
                if (!routed(system)) return system;
                const { staffChanges, ...rest } = system;
                const kept = staffChanges!.filter((change) => !routesOnlyPerformer(change, performer));
                return kept.length > 0 ? { ...rest, staffChanges: kept } : rest;
              }),
            })),
          }
        : {}),
    })),
  };
}

/**
 * Show the performer's parts on its lead staff in each layout, replacing
 * authored staff changes between them, so the staff follows its
 * `instrumentChanges` as they are edited. Parts already on their own staves
 * stay there.
 */
function sharePerformerStaves(input: Score, performer: Performer): Score {
  const score = withoutPerformerStaffChanges(input, performer);
  if (!score.layouts) return score;
  return {
    ...score,
    layouts: score.layouts.map((layout) => {
      const lead = performer.parts.find((id) => referencesPart(layout.content, id));
      if (!lead) return layout;
      let content = layout.content;
      for (const member of performer.parts) {
        if (!referencesPart(content, member)) content = addSourceBesideHost(content, lead, member);
      }
      return content === layout.content ? layout : { ...layout, content };
    }),
  };
}

/**
 * Remove a performer's part. Ranges it played go back to the part that was
 * active before them (or after them, for an opening range), with their
 * content, before the part, its staff sources, and its membership go.
 */
export function removePerformerPart(input: Score, partId: string): Score {
  let score = input;
  const performer = switchingPerformerOfPart(score, partId);
  if (performer) {
    const located = locateInstrumentChanges(score, performer);
    for (const change of [...located].reverse()) {
      if (change.part !== partId) continue;
      const position = located.indexOf(change);
      if (position > 0) {
        score = removePerformerChangeAtBar(score, partId, change.measureIndex);
        continue;
      }
      const following = located[1];
      if (!following) continue;
      const end = rangeEnd(score, locateChanges(score, partId), 0);
      score = {
        ...score,
        parts: moveMeasureRange(score.parts, partId, following.part, 0, end),
      };
    }
  }
  const removed = new Set([partId]);
  const performers = removePartsFromPerformers(score.performers, removed);
  const { performers: _performers, ...rest } = score;
  const labelTargets = new Set([
    ...score.parts.flatMap((part) => (part.id && part.id !== partId ? [part.id] : [])),
    ...(performers ?? []).flatMap((candidate) => (candidate.id ? [candidate.id] : [])),
  ]);
  return {
    ...rest,
    parts: score.parts.filter((part) => part.id !== partId),
    ...(performers ? { performers } : {}),
    ...(score.layouts
      ? {
          layouts: score.layouts.map((layout) => ({
            ...layout,
            content: dropStaleLabelTargets(removeSource(layout.content, partId), labelTargets),
          })),
        }
      : {}),
  };
}

function withoutStaleTarget<T extends { labelRef?: LayoutStaff["labelRef"] }>(
  node: T,
  targets: ReadonlySet<string>,
): T {
  const target = node.labelRef?.target;
  if (target === undefined || targets.has(target)) return node;
  const { target: _stale, ...labelRef } = node.labelRef!;
  return { ...node, labelRef };
}

/** Drop label targets naming a removed part or performer, so the staff's own source labels it. */
function dropStaleLabelTargets(content: LayoutContent[], targets: ReadonlySet<string>): LayoutContent[] {
  return content.map((node): LayoutContent => {
    if (node.type === "group") {
      return { ...withoutStaleTarget(node, targets), content: dropStaleLabelTargets(node.content, targets) };
    }
    return {
      ...withoutStaleTarget(node, targets),
      sources: node.sources.map((source) => withoutStaleTarget(source, targets)),
    };
  });
}

function locateChanges(score: Score, partId: string): InstrumentChange[] {
  const performer = switchingPerformerOfPart(score, partId);
  if (!performer) return [];
  return locateInstrumentChanges(score, performer).map((change) => performer.instrumentChanges![change.index]!);
}
