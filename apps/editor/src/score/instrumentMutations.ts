/**
 * instrumentMutations — add / remove / re-arrange Player parts on an
 * existing Score, preserving music data and re-deriving layouts.
 *
 * Extracted from ScoreMutations.ts to keep that file under the lint cap.
 */

import type { LayoutContent, LayoutGroup, LayoutStaff, Part, Score, ScoreDefinition } from "@viritura/core";
import {
  performersOfPart,
  pruneFretboards,
  pruneMixerSettings,
  removePartsFromPerformers,
  resolvePartDisplayNames,
} from "@viritura/core";
import {
  addPerformerPart,
  foldPerformerStaves,
  performersOnSharedStaves,
  removePerformerPart,
} from "./performerMutations";
import { performerBlockPartIds, performerDisplayName } from "./performerRoster";
import {
  type Player,
  FAMILY_META,
  INSTRUMENT_CATALOG,
  createPlayer,
  getCatalogInstrument,
  buildPartTransposition,
} from "./InstrumentCatalog";
import { buildLayouts, buildScoreDefinitions, buildStaffNodeForPart } from "./layoutBuilder";
import { buildEmptyMeasures, createCatalogPart, persistedPartNames } from "./catalogPart";
import { buildOrchestralLayoutGroups, orchestralInstrumentGroup } from "./layoutGrouping";
import { preserveCondensedStaves } from "../app/condensedLayout";
import { carryStaffTablature, seedStaffTablature } from "./tablature";

export { buildStaffNodeForPart } from "./layoutBuilder";

// ─── Extract players from an existing Score ──────────────────────

/** A player derived from an existing part in the Score. */
export interface ExistingPlayer extends Player {
  /** Index of this player's part in the Score.parts array. */
  partIndex: number;
}

/**
 * Returns true when an instrument with this name pattern is compatible
 * with the requested transposition (or lack thereof).
 */
function transpositionMatches(inst: (typeof INSTRUMENT_CATALOG)[number], halfSteps: number | undefined): boolean {
  if (halfSteps !== undefined) return inst.transposition?.halfSteps === halfSteps;
  return !inst.transposition;
}

type NameMatcher = (
  inst: (typeof INSTRUMENT_CATALOG)[number],
  part: Part,
  nameLower: string,
  staves: number,
  halfSteps: number | undefined,
) => string | null;

/** Exact match on the full catalog name (already encodes transposition). */
const matchExactName: NameMatcher = (inst, part, _nl, staves) =>
  inst.name === part.name && inst.staves === staves ? inst.id : null;

/** Exact match on `baseName` (the user-facing string typically stored in MNX). */
const matchBaseName: NameMatcher = (inst, part, _nl, staves, halfSteps) =>
  inst.baseName === part.name && inst.staves === staves && transpositionMatches(inst, halfSteps) ? inst.id : null;

/** Case-insensitive exact match against `baseName` (falling back to `name`). */
const matchCaseInsensitiveName: NameMatcher = (inst, _part, nameLower, staves, halfSteps) => {
  const target = (inst.baseName ?? inst.name).toLowerCase();
  return nameLower === target && inst.staves === staves && transpositionMatches(inst, halfSteps) ? inst.id : null;
};

/** Prefix match — accepts numeric suffixes (e.g. "Flute 1" -> "Flute"). */
const matchPrefixWithNumber: NameMatcher = (inst, part, _nl, staves) => {
  const target = inst.baseName ?? inst.name;
  if (!part.name.startsWith(target) || inst.staves !== staves) return null;
  const suffix = part.name.slice(target.length).trim();
  return suffix === "" || /^\d+$/.test(suffix) ? inst.id : null;
};

/** Case-insensitive substring (e.g. "Alto Trombone" contains "trombone"). */
const matchSubstring: NameMatcher = (inst, _part, nameLower, staves, halfSteps) => {
  const target = (inst.baseName ?? inst.name).toLowerCase();
  return nameLower.includes(target) && inst.staves === staves && transpositionMatches(inst, halfSteps) ? inst.id : null;
};

const NAME_MATCHERS: readonly NameMatcher[] = [
  matchExactName,
  matchBaseName,
  matchCaseInsensitiveName,
  matchPrefixWithNumber,
  matchSubstring,
];

/** Try every name-based heuristic to match a Part back to a catalog instrument. */
function matchInstrumentByName(part: Part, staves: number, halfSteps?: number): string | null {
  const nameLower = part.name.toLowerCase();
  for (const matcher of NAME_MATCHERS) {
    for (const inst of INSTRUMENT_CATALOG) {
      const hit = matcher(inst, part, nameLower, staves, halfSteps);
      if (hit) return hit;
    }
  }
  return null;
}

/**
 * Guess the instrument ID for a part by matching transposition + staves.
 * Returns null if no reasonable match is found.
 */
function guessInstrumentId(part: Part): string | null {
  const staves = part.staves ?? 1;
  const halfSteps = part.transposition?.interval?.halfSteps;

  const byName = matchInstrumentByName(part, staves, halfSteps);
  if (byName) return byName;

  // Match by transposition + staves
  if (halfSteps !== undefined) {
    for (const inst of INSTRUMENT_CATALOG) {
      if (inst.transposition?.halfSteps === halfSteps && inst.staves === staves) return inst.id;
    }
  }
  return null;
}

/**
 * Extract a player list from a Score by inspecting its parts.
 * Tries to map each part back to a catalog instrument by matching
 * the instrument's transposition and staves.
 */
export function extractPlayersFromScore(score: Score): ExistingPlayer[] {
  const players: Player[] = [];
  const indices: number[] = [];

  for (let i = 0; i < score.parts.length; i++) {
    const part = score.parts[i]!;
    // Prefer the explicit catalog identity stored in `_x.viritura.instrumentId`
    // (set by the wizard / addInstrumentToScore). Falls back to the heuristic
    // matcher for legacy MNX, hand-edited files, or imports.
    const explicitId = part._x?.viritura?.instrumentId;
    const instId = (explicitId && getCatalogInstrument(explicitId) ? explicitId : null) ?? guessInstrumentId(part);
    if (instId) {
      const player = createPlayer(instId);
      // Preserve the part's stored base name (which may have been user-edited)
      player.displayName = part.name;
      player.displayShortName = part.shortName ?? player.displayShortName;
      players.push(player);
    } else {
      // No catalog match — create a synthetic player preserving the part's identity.
      // Use a unique pseudo-ID so renumberPlayers won't group it with unrelated instruments.
      const pseudoId = `__unknown_${i}`;
      const player: Player = {
        uid: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
        instrumentId: pseudoId,
        displayName: part.name,
        displayShortName: part.shortName ?? part.name,
      };
      players.push(player);
    }
    indices.push(i);
  }

  return players.map((p, i) => ({ ...p, partIndex: indices[i]! }));
}

// ─── Apply player changes to an existing Score ──────────────────

export interface PlayerChange {
  /** Desired player order after edits. */
  players: Player[];
  /** For existing players, the index of their original part (-1 = new). */
  originalPartIndices: number[];
}

/** Update fields on an existing Part while preserving its music data. */
function updateExistingPart(existing: Part, player: Player, partId: string): Part {
  const inst = getCatalogInstrument(player.instrumentId);
  const updated: Part = {
    ...existing,
    id: partId,
    name: player.displayName,
    measures: existing.measures,
  };
  if (player.displayShortName) updated.shortName = player.displayShortName;
  const numStaves = inst?.staves ?? existing.staves;
  if (numStaves !== undefined && numStaves > 1) updated.staves = numStaves;
  if (inst?.transposition) {
    updated.transposition = buildPartTransposition(inst.transposition);
  }
  return updated;
}

/** Build a brand-new Part with empty measures for a player without prior data. */
export function buildNewPart(player: Player, partId: string, measureCount: number): Part {
  const inst = getCatalogInstrument(player.instrumentId);
  const staves = inst?.staves ?? 1;
  return {
    id: partId,
    name: player.displayName,
    ...(player.displayShortName ? { shortName: player.displayShortName } : {}),
    measures: buildEmptyMeasures(inst, measureCount),
    ...(staves > 1 ? { staves } : {}),
    ...(inst?.transposition ? { transposition: buildPartTransposition(inst.transposition) } : {}),
  };
}

/**
 * Apply player changes to an existing Score, preserving music data for
 * existing parts and generating empty measures for new ones.
 * Returns a new Score object (does not mutate the input).
 */
export function applyPlayerChanges(score: Score, change: PlayerChange): Score {
  const { players, originalPartIndices } = change;
  const measureCount = score.global.measures.length;
  const newParts: Part[] = [];
  const partIds: string[] = [];
  const isNew: boolean[] = [];
  const usedIds = new Set(score.parts.flatMap((part) => (part.id ? [part.id] : [])));
  let newPartNumber = score.parts.length + 1;

  for (let i = 0; i < players.length; i++) {
    const player = players[i]!;
    const origIdx = originalPartIndices[i]!;
    const existing = origIdx >= 0 && origIdx < score.parts.length ? score.parts[origIdx] : undefined;
    let partId = existing?.id;
    if (partId && partIds.includes(partId)) partId = undefined;
    if (!partId) {
      while (usedIds.has(`P${newPartNumber}`)) newPartNumber++;
      partId = `P${newPartNumber++}`;
      usedIds.add(partId);
    }
    partIds.push(partId);

    isNew.push(!existing);
    if (existing) {
      newParts.push(updateExistingPart(existing, player, partId));
    } else {
      newParts.push(buildNewPart(player, partId, measureCount));
    }
  }

  const previousLayouts = new Map((score.layouts ?? []).map((layout) => [layout.id, layout.content]));
  const layouts = buildLayouts(players, partIds, (i) => isNew[i]!).map((layout) => ({
    ...layout,
    content: carryStaffTablature(layout.content, previousLayouts.get(layout.id)),
  }));
  const scores = buildScoreDefinitions(players, partIds);
  const kept = new Set(partIds);
  const removed = new Set(score.parts.flatMap((part) => (part.id && !kept.has(part.id) ? [part.id] : [])));
  const performers = removePartsFromPerformers(score.performers, removed);
  const shared = performersOnSharedStaves(score);
  const { performers: _previous, ...rest } = score;
  const rebuilt: Score = { ...rest, parts: newParts, layouts, scores, ...(performers ? { performers } : {}) };
  const folded = foldPerformerStaves(
    rebuilt,
    (performers ?? []).filter((performer) =>
      shared.some((original) => performer.parts.every((id) => original.parts.includes(id))),
    ),
  );

  return pruneMixerSettings(folded);
}

// ─── Remove a part from layout content ──────────────────────────

/** Remove all staff nodes referencing a given part ID from the layout tree. */
export function removePartFromContent(content: LayoutContent[], partId: string): LayoutContent[] {
  return content
    .map((node): LayoutContent | null => {
      if (node.type === "group") {
        const filtered = removePartFromContent(node.content, partId);
        if (filtered.length === 0) return null;
        return { ...node, content: filtered };
      }
      if (node.sources.some((s) => s.part === partId)) return null;
      return node;
    })
    .filter((n): n is LayoutContent => n !== null);
}

// ─── Add an instrument ───────────────────────────────────────────

interface NewInstrumentNames {
  displayName: string;
  displayShortName: string;
}

/** Allocate a fresh, unique part id of the form `P{n}`. */
export function nextUniquePartId(score: Score): string {
  const existingIds = new Set(score.parts.map((p) => p.id).filter(Boolean));
  let partNum = score.parts.length + 1;
  while (existingIds.has(`P${partNum}`)) partNum++;
  return `P${partNum}`;
}

/** Resolve a fresh display name + short name, auto-numbering if same-instrument already exists. */
function resolveNewInstrumentNames(
  score: Score,
  inst: NonNullable<ReturnType<typeof getCatalogInstrument>>,
): NewInstrumentNames {
  const baseName = inst.baseName ?? inst.name;
  const sameInstrumentCount = score.parts.filter(
    (p) => p.name === baseName || p.name === inst.name || p.name.startsWith(baseName + " "),
  ).length;
  const needsNumber = sameInstrumentCount > 0;
  return {
    displayName: needsNumber ? `${baseName} ${sameInstrumentCount + 1}` : baseName,
    displayShortName: needsNumber ? `${inst.shortName} ${sameInstrumentCount + 1}` : inst.shortName,
  };
}

/** Find or create a family group and append `newStaffNode` to it. */
export function appendStaffToFullScoreContent(
  content: LayoutContent[],
  familyLabel: string | undefined,
  newStaffNode: LayoutContent,
): LayoutContent[] {
  if (familyLabel) {
    for (let i = 0; i < content.length; i++) {
      const node = content[i]!;
      if (node.type === "group" && (node as LayoutGroup).label === familyLabel) {
        const updated = [...content];
        const group = { ...(node as LayoutGroup) };
        group.content = [...group.content, newStaffNode];
        updated[i] = group;
        return updated;
      }
    }
  }
  return [...content, newStaffNode];
}

/** Identify the layout id(s) that represent the full-score / condensed-score view. */
function collectFullScoreLayoutIds(score: Score): Set<string> {
  const ids = new Set<string>();
  for (const sd of score.scores ?? []) {
    const name = sd.name?.trim().toLocaleLowerCase();
    if ((name === "full score" || name === "condensed score") && sd.layout) {
      ids.add(sd.layout);
    }
  }
  if (ids.size === 0 && (score.layouts ?? []).length > 0) {
    ids.add(score.layouts![0]!.id);
  }
  return ids;
}

function catalogInstrumentForPart(part: Part) {
  const explicitId = part._x?.viritura?.instrumentId;
  const instrumentId = (explicitId && getCatalogInstrument(explicitId) ? explicitId : null) ?? guessInstrumentId(part);
  return instrumentId ? getCatalogInstrument(instrumentId) : undefined;
}

function sortPartsInScoreOrder(parts: readonly Part[]): Part[] {
  return parts
    .map((part, index) => ({ part, index, instrument: catalogInstrumentForPart(part) }))
    .sort((left, right) => {
      if (!left.instrument && !right.instrument) return left.index - right.index;
      if (!left.instrument) return 1;
      if (!right.instrument) return -1;
      return (
        FAMILY_META[left.instrument.family].order - FAMILY_META[right.instrument.family].order ||
        left.instrument.scoreOrder - right.instrument.scoreOrder ||
        left.index - right.index
      );
    })
    .map(({ part }) => part);
}

function collectLayoutPartIds(content: readonly LayoutContent[], out = new Set<string>()): Set<string> {
  for (const node of content) {
    if (node.type === "group") collectLayoutPartIds(node.content, out);
    else for (const source of node.sources) out.add(source.part);
  }
  return out;
}

function canonicalLayoutContent(
  score: Score,
  layout: { content: LayoutContent[] },
  newPartId: string,
): LayoutContent[] {
  const members = collectLayoutPartIds(layout.content);
  members.add(newPartId);
  return buildOrchestralLayoutGroups(
    score.parts
      .filter((part) => part.id && members.has(part.id))
      .map((part) => {
        const instrument = catalogInstrumentForPart(part);
        return {
          family: instrument?.family,
          subGroup: orchestralInstrumentGroup(instrument?.id),
          node:
            instrument && part.id
              ? part.id === newPartId
                ? seedStaffTablature(buildStaffNodeForPart(instrument, part.id), instrument.id)
                : buildStaffNodeForPart(instrument, part.id)
              : ({ type: "staff", sources: [{ part: part.id!, labelRef: { ref: "auto" } }] } as LayoutStaff),
        };
      }),
  );
}

/**
 * Synchronize per-part score definitions with derived part display names. A
 * part score whose layout also shows the rest of that part's performer is
 * named after the performer.
 */
export function synchronizePartScoreDefinitions(
  parts: readonly Part[],
  scores: readonly ScoreDefinition[],
  context: Pick<Score, "performers" | "layouts"> = {},
): ScoreDefinition[] {
  const displayNames = resolvePartDisplayNames(parts);
  const derive = (part: Part, index: number, layoutId: string) => {
    const layout = context.layouts?.find((candidate) => candidate.id === layoutId);
    const shown = layout ? collectLayoutPartIds(layout.content) : undefined;
    const performer = shown && shown.size > 1 ? performersOfPart(context, part.id)[0] : undefined;
    const name =
      performer && [...shown!].every((id) => performer.parts.includes(id))
        ? performerDisplayName(performer, parts)
        : displayNames[index]!.displayName;
    return { name, useWritten: part.transposition ? (true as const) : undefined };
  };
  const byLayout = new Map<string, { name: string; useWritten: true | undefined }>(
    parts.flatMap((part, index) =>
      part.id
        ? [
            [`L-${part.id}`, derive(part, index, `L-${part.id}`)] as const,
            [`part-${part.id}`, derive(part, index, `part-${part.id}`)] as const,
          ]
        : [],
    ),
  );
  return scores.map((score) => {
    const derived = score.layout ? byLayout.get(score.layout) : undefined;
    if (!derived) return { ...score };
    const next = { ...score, name: derived.name };
    if (derived.useWritten) next.useWritten = true;
    else delete next.useWritten;
    return next;
  });
}

/**
 * Add a new instrument (Part) in catalog score order. Canonical Full Score and
 * Condensed Score targets are rebuilt with conventional family/subfamily
 * grouping; custom targets retain their authored structure and receive one
 * appended staff. A per-part layout and score definition are always created.
 *
 * `targetLayoutIds` selects which existing layouts receive the new staff. When
 * omitted, the canonical full-/condensed-score layout(s) are used (legacy
 * behavior). Pass an explicit (possibly empty) list to control exactly which
 * conductor scores the instrument joins; the per-part extract score is always
 * created regardless.
 */
export function addInstrumentToScore(score: Score, instrumentId: string, targetLayoutIds?: readonly string[]): Score {
  const inst = getCatalogInstrument(instrumentId);
  if (!inst) return score;

  const newPartId = nextUniquePartId(score);
  const names = resolveNewInstrumentNames(score, inst);
  const measureCount = score.global.measures.length;

  const storedNames = persistedPartNames(inst, { name: names.displayName, shortName: names.displayShortName });
  const { part: newPart, sounds: newSounds } = createCatalogPart(
    inst,
    newPartId,
    storedNames,
    measureCount,
    score.parts.length,
    undefined,
    new Set(Object.keys(score.global.sounds ?? {})),
  );

  const newParts = sortPartsInScoreOrder([...score.parts.map((p) => ({ ...p })), newPart]);
  const scoreWithPart = { ...score, parts: newParts };
  const newStaffNode = seedStaffTablature(buildStaffNodeForPart(inst, newPartId), inst.id);
  const familyLabel = FAMILY_META[inst.family]?.label;
  const targetIds = targetLayoutIds ? new Set(targetLayoutIds) : collectFullScoreLayoutIds(score);
  const canonicalIds = collectFullScoreLayoutIds(score);

  const newLayouts = (score.layouts ?? []).map((layout) =>
    targetIds.has(layout.id)
      ? {
          ...layout,
          content: canonicalIds.has(layout.id)
            ? preserveCondensedStaves(
                carryStaffTablature(canonicalLayoutContent(scoreWithPart, layout, newPartId), layout.content),
                layout.content,
              )
            : appendStaffToFullScoreContent(layout.content, familyLabel, newStaffNode),
        }
      : layout,
  );

  // Per-part layout
  newLayouts.push({
    id: `L-${newPartId}`,
    content: [seedStaffTablature(buildStaffNodeForPart(inst, newPartId, false), inst.id)],
  });

  // Per-part score definition
  const newScoreDef: ScoreDefinition = {
    name: names.displayName,
    layout: `L-${newPartId}`,
    pageSetupRole: "part",
    ...(inst.transposition ? { useWritten: true } : {}),
  };
  const newScores = synchronizePartScoreDefinitions(newParts, [...(score.scores ?? []), newScoreDef], {
    performers: score.performers,
    layouts: newLayouts,
  });

  let newGlobal = score.global;
  if (Object.keys(newSounds).length > 0) {
    newGlobal = {
      ...score.global,
      sounds: { ...(score.global.sounds ?? {}), ...newSounds },
    };
  }

  return { ...score, global: newGlobal, parts: newParts, layouts: newLayouts, scores: newScores };
}

// ─── Add a doubling ──────────────────────────────────────────────

/**
 * Add a catalog instrument that the player of `hostPartId` doubles on. The
 * new part joins the host's performer (created when needed), shares every
 * staff the host appears on, and starts silent. Part scores that show the
 * host now show the whole performer and take its name.
 */
export function addDoublingInstrument(
  score: Score,
  hostPartId: string,
  instrumentId: string,
): { score: Score; part: Part } | null {
  const inst = getCatalogInstrument(instrumentId);
  if (!inst || !score.parts.some((part) => part.id === hostPartId)) return null;
  const { part, sounds } = createCatalogPart(
    inst,
    nextUniquePartId(score),
    persistedPartNames(inst, { name: inst.name, shortName: inst.shortName }),
    score.global.measures.length,
    score.parts.length,
    undefined,
    new Set(Object.keys(score.global.sounds ?? {})),
  );
  const added = addPerformerPart(score, hostPartId, part);
  const global =
    Object.keys(sounds).length > 0
      ? { ...added.global, sounds: { ...(added.global.sounds ?? {}), ...sounds } }
      : added.global;
  return {
    score: {
      ...added,
      global,
      ...(added.scores ? { scores: synchronizePartScoreDefinitions(added.parts, added.scores, added) } : {}),
    },
    part,
  };
}

// ─── Remove an instrument ────────────────────────────────────────

/**
 * Incrementally remove an instrument (Part) from an existing Score.
 *
 * Note: keeps stale entries in `global.sounds` if a kit-bearing part is
 * removed. They are harmless because nothing references them.
 *
 * without rebuilding other layouts. Removes the Part, its staff nodes
 * from all layouts, its per-part layout, and its score definition. A part
 * that a performer plays leaves only its own sources, so staves it shares
 * with the performer's other parts remain, and the ranges it played return
 * to the part that resumes.
 */
export function removeInstrumentFromScore(score: Score, partId: string): Score {
  const partIndex = score.parts.findIndex((p) => p.id === partId);
  if (partIndex < 0) return score;
  if (score.parts.length <= 1) return score;

  const perPartLayoutId = `L-${partId}`;
  const inPerformer = performersOfPart(score, partId).length > 0;
  const base = inPerformer ? removePerformerPart(score, partId) : score;
  const newParts = base.parts.filter((p) => p.id !== partId).map((p) => ({ ...p }));
  const newLayouts = (base.layouts ?? [])
    .filter((l) => l.id !== perPartLayoutId)
    .map((layout) => (inPerformer ? layout : { ...layout, content: removePartFromContent(layout.content, partId) }));
  const performers = removePartsFromPerformers(base.performers, new Set([partId]));

  const newScores = synchronizePartScoreDefinitions(
    newParts,
    (base.scores ?? []).filter((sd) => sd.layout !== perPartLayoutId),
    { performers, layouts: newLayouts },
  );

  const { performers: _performers, ...rest } = base;
  return pruneMixerSettings(
    pruneFretboards({
      ...rest,
      parts: newParts,
      layouts: newLayouts,
      scores: newScores,
      ...(performers ? { performers } : {}),
    }),
  );
}

// ─── Reorder an instrument ───────────────────────────────────────

/** Does this node's subtree reference any of `partIds`? */
function subtreeReferencesParts(node: LayoutContent, partIds: ReadonlySet<string>): boolean {
  if (node.type === "group") return node.content.some((c) => subtreeReferencesParts(c, partIds));
  return node.sources.some((s) => partIds.has(s.part));
}

/** Does this node's subtree reference *only* `partIds` (and nothing else)? */
function subtreeReferencesOnlyParts(node: LayoutContent, partIds: ReadonlySet<string>): boolean {
  if (node.type === "group") {
    return node.content.length > 0 && node.content.every((c) => subtreeReferencesOnlyParts(c, partIds));
  }
  return node.sources.length > 0 && node.sources.every((s) => partIds.has(s.part));
}

interface OwnerPosition {
  container: LayoutContent[];
  index: number;
}

/**
 * Locate, in tree order, the top-most nodes that belong entirely to
 * `partIds`, returning each one's live container array and index. For a
 * single-staff part this is the staff node; for a multi-staff (brace) part it
 * is the brace group; for a part nested inside a mixed family group it is the
 * staff node within that group. A performer's parts may own one shared staff
 * or several separate ones.
 */
function findPartOwners(content: LayoutContent[], partIds: ReadonlySet<string>, out: OwnerPosition[] = []) {
  for (let i = 0; i < content.length; i++) {
    const node = content[i]!;
    if (subtreeReferencesOnlyParts(node, partIds)) out.push({ container: content, index: i });
    else if (node.type === "group" && subtreeReferencesParts(node, partIds)) {
      findPartOwners(node.content, partIds, out);
    }
  }
  return out;
}

/** Drop empty groups left behind after a node is moved out of them. */
function pruneEmptyGroups(content: LayoutContent[]): LayoutContent[] {
  return content
    .map((node) =>
      node.type === "group" ? { ...node, content: pruneEmptyGroups((node as LayoutGroup).content) } : node,
    )
    .filter((node) => !(node.type === "group" && (node as LayoutGroup).content.length === 0));
}

/**
 * Move the nodes owned by `fromPartIds` so they sit immediately before/after
 * the nodes owned by `toPartIds`, joining the target's container (so a part
 * dragged next to members of a family group joins that group). Preserves brace
 * groups and other groupings of the moved parts.
 */
function movePartOwnerNodes(
  content: LayoutContent[],
  fromPartIds: ReadonlySet<string>,
  toPartIds: ReadonlySet<string>,
  placeAfter: boolean,
): LayoutContent[] {
  const tree = structuredClone(content);
  const from = findPartOwners(tree, fromPartIds);
  if (from.length === 0) return content;
  const moved = from.map(({ container, index }) => container[index]!);
  for (const { container, index } of [...from].reverse()) container.splice(index, 1);
  const pruned = pruneEmptyGroups(tree);
  const to = findPartOwners(pruned, toPartIds);
  const anchor = placeAfter ? to.at(-1) : to[0];
  if (!anchor) return content;
  anchor.container.splice(placeAfter ? anchor.index + 1 : anchor.index, 0, ...moved);
  return pruned;
}

/**
 * Reorder an instrument in the ensemble roster, moving `fromPartId` to sit
 * immediately before/after `toPartId`. A part a performer plays moves with
 * the performer's other parts, and lands before or after the whole of the
 * target's performer. Updates both the `parts` array (the roster order) and
 * the full-score layout(s) so the engraved score follows.
 */
export function reorderInstrumentInScore(
  score: Score,
  fromPartId: string,
  toPartId: string,
  placeAfter: boolean,
): Score {
  if (fromPartId === toPartId) return score;
  if (!score.parts.some((p) => p.id === fromPartId) || !score.parts.some((p) => p.id === toPartId)) return score;

  const fromBlock = new Set(performerBlockPartIds(score, fromPartId));
  const toBlock = new Set(performerBlockPartIds(score, toPartId));
  if (fromBlock.has(toPartId)) return score;

  const movedParts = score.parts.filter((p) => p.id !== undefined && fromBlock.has(p.id)).map((p) => ({ ...p }));
  const newParts = score.parts.filter((p) => p.id === undefined || !fromBlock.has(p.id)).map((p) => ({ ...p }));
  const targetIndices = newParts.flatMap((p, index) => (p.id !== undefined && toBlock.has(p.id) ? [index] : []));
  const insertAt = placeAfter ? targetIndices.at(-1)! + 1 : targetIndices[0]!;
  newParts.splice(insertAt, 0, ...movedParts);

  const fullScoreLayoutIds = collectFullScoreLayoutIds(score);
  const newLayouts = (score.layouts ?? []).map((layout) =>
    fullScoreLayoutIds.has(layout.id)
      ? { ...layout, content: movePartOwnerNodes(layout.content, fromBlock, toBlock, placeAfter) }
      : layout,
  );

  return { ...score, parts: newParts, layouts: newLayouts };
}
