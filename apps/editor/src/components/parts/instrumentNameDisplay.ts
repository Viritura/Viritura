import type {
  InstrumentNameDisplayDefaults,
  InstrumentNameDisplayPolicy,
  InstrumentNameDisplaySettings,
  LayoutContent,
  LayoutDefinition,
  PageSetupRole,
  Score,
  ScoreDefinition,
  StaffLabelRef,
} from "@viritura/core";
import {
  BUILT_IN_INSTRUMENT_NAME_DISPLAY,
  cloneContentWithFreshIds,
  collectLayoutParts,
  correspondingLayoutStaffIds,
  generateId,
  houseInstrumentNameDisplay,
  scorePageSetupRole,
} from "@viritura/core";
import { scoreLayoutIds } from "../../score/scoreLayoutIds";

export { effectiveInstrumentNameDisplay } from "@viritura/core";
export type { InstrumentNameDisplayValue, InstrumentNameDisplaySource } from "@viritura/core";

function applyLabelRef(content: LayoutContent[], labelRef: StaffLabelRef | undefined, resetGroupLabels: boolean): void {
  for (const node of content) {
    if (node.type === "group") {
      if (resetGroupLabels && collectLayoutParts(node.content).size <= 1) {
        delete node.label;
        delete node.labelRef;
      }
      applyLabelRef(node.content, labelRef, resetGroupLabels);
      continue;
    }
    delete node.label;
    delete node.labelRef;
    for (const source of node.sources) {
      delete source.label;
      delete source.labelRef;
    }
    if (labelRef !== undefined) node.labelRef = labelRef;
  }
}

function setInstrumentNameDisplay(
  content: readonly LayoutContent[],
  labelRef: StaffLabelRef | undefined,
  resetGroupLabels: boolean,
): LayoutContent[] {
  const next = structuredClone(content) as LayoutContent[];
  applyLabelRef(next, labelRef, resetGroupLabels);
  return next;
}

export function instrumentNameDisplayLayoutIds(score: ScoreDefinition): Set<string> {
  return new Set(scoreLayoutIds(score));
}

function standardLabelRef(settings: InstrumentNameDisplaySettings): StaffLabelRef | undefined {
  const { firstSystem, subsequentSystems } = settings;
  if (firstSystem === "hidden" && subsequentSystems === "hidden") return undefined;
  if (firstSystem === "full" && subsequentSystems === "full") return { ref: "name" };
  if (firstSystem === "short" && subsequentSystems === "short") return { ref: "shortName" };
  // MNX has no hidden-first or short-first reference; `auto` is the closest standard label.
  return { ref: "auto" };
}

/**
 * Rewrite the standard MNX labels of the given score views' layouts so other
 * MNX software sees the chosen display. Layouts shared with views outside the
 * batch are cloned first so those views keep their labels.
 */
function rewriteScoreLabels(
  layouts: readonly LayoutDefinition[],
  scores: readonly ScoreDefinition[],
  scoreIndices: readonly number[],
  settings: InstrumentNameDisplaySettings,
  resetGroupLabels = false,
): { layouts: LayoutDefinition[]; scores: ScoreDefinition[] } {
  const batch = new Set(scoreIndices.filter((index) => scores[index]));
  const layoutIds = new Set([...batch].flatMap((index) => [...instrumentNameDisplayLayoutIds(scores[index]!)]));
  const labelRef = standardLabelRef(settings);
  const layoutsUsedByOtherScores = new Set<string>();
  scores.forEach((candidate, index) => {
    if (!batch.has(index)) {
      for (const id of instrumentNameDisplayLayoutIds(candidate)) layoutsUsedByOtherScores.add(id);
    }
  });
  const replacements = new Map<string, string>();
  const staffIds = new Map<string, Map<string, string>>();
  const nextLayouts = layouts.flatMap((layout) => {
    if (!layoutIds.has(layout.id)) return [layout];
    const updated = { ...layout, content: setInstrumentNameDisplay(layout.content, labelRef, resetGroupLabels) };
    if (!layoutsUsedByOtherScores.has(layout.id)) return [updated];
    const id = generateId();
    replacements.set(layout.id, id);
    const content = cloneContentWithFreshIds(updated.content);
    staffIds.set(layout.id, correspondingLayoutStaffIds(updated.content, content)!);
    return [layout, { ...updated, id, content }];
  });
  const nextScores = scores.map((score, index) => {
    if (!batch.has(index)) return score;
    const nextScore = { ...score };
    if (nextScore.layout) nextScore.layout = replacements.get(nextScore.layout) ?? nextScore.layout;
    nextScore.pages = nextScore.pages?.map((page) => ({
      ...page,
      ...(page.layout ? { layout: replacements.get(page.layout) ?? page.layout } : {}),
      systems: page.systems.map((system) => {
        const originalLayout = system.layout ?? page.layout ?? score.layout;
        const ids = originalLayout ? staffIds.get(originalLayout) : undefined;
        return {
          ...system,
          ...(system.layout ? { layout: replacements.get(system.layout) ?? system.layout } : {}),
          staffChanges: system.staffChanges?.map((change) => ({
            ...change,
            staff: ids?.get(change.staff) ?? change.staff,
            sources: change.sources.map(({ label: _label, labelRef: _labelRef, ...source }) => source),
          })),
        };
      }),
    }));
    if (!nextScore.pages) delete nextScore.pages;
    return nextScore;
  });
  return { layouts: nextLayouts, scores: nextScores };
}

/** Override the house style for one score view and mirror it into its MNX labels. */
export function setScoreInstrumentNameDisplay(
  layouts: readonly LayoutDefinition[],
  scores: readonly ScoreDefinition[],
  scoreIndex: number,
  settings: InstrumentNameDisplaySettings,
): { layouts: LayoutDefinition[]; scores: ScoreDefinition[] } {
  if (!scores[scoreIndex]) return { layouts: [...layouts], scores: [...scores] };
  const next = rewriteScoreLabels(layouts, scores, [scoreIndex], settings);
  next.scores[scoreIndex] = { ...next.scores[scoreIndex]!, instrumentNameDisplay: { ...settings } };
  return next;
}

/** Remove a score view's override so it follows the house style for its role again. */
export function resetScoreInstrumentNameDisplay(document: Score, scoreIndex: number): Score {
  const view = document.scores?.[scoreIndex];
  if (!view) return document;
  const settings = houseInstrumentNameDisplay(document, scorePageSetupRole(document, scoreIndex));
  const next = rewriteScoreLabels(document.layouts ?? [], document.scores ?? [], [scoreIndex], settings, true);
  const { instrumentNameDisplay: _removed, ...rest } = next.scores[scoreIndex]!;
  next.scores[scoreIndex] = rest;
  return { ...document, layouts: next.layouts, scores: next.scores };
}

/** Override one score view's labels, or with `null` return it to the house style. */
export function changeScoreInstrumentNameDisplay(
  document: Score,
  scoreIndex: number,
  settings: InstrumentNameDisplaySettings | null,
): Score {
  if (settings === null) return resetScoreInstrumentNameDisplay(document, scoreIndex);
  const next = setScoreInstrumentNameDisplay(document.layouts ?? [], document.scores ?? [], scoreIndex, settings);
  return { ...document, layouts: next.layouts, scores: next.scores };
}

/**
 * Set (or with `undefined`, reset to built-in) the house-style instrument labels
 * for a role, and update the MNX labels of every view of that role that does
 * not override them.
 */
export function setHouseInstrumentNameDisplay(
  document: Score,
  role: PageSetupRole,
  settings: InstrumentNameDisplaySettings | undefined,
): Score {
  const defaults: InstrumentNameDisplayDefaults = { ...document.instrumentNameDisplayDefaults };
  if (settings) defaults[role] = { ...settings };
  else delete defaults[role];
  const inheriting = (document.scores ?? []).flatMap((view, index) =>
    !view.instrumentNameDisplay && scorePageSetupRole(document, index) === role ? [index] : [],
  );
  const next = rewriteScoreLabels(
    document.layouts ?? [],
    document.scores ?? [],
    inheriting,
    settings ?? BUILT_IN_INSTRUMENT_NAME_DISPLAY[role],
  );
  const nextDocument: Score = { ...document, layouts: next.layouts, scores: next.scores };
  if (defaults.score || defaults.part) nextDocument.instrumentNameDisplayDefaults = defaults;
  else delete nextDocument.instrumentNameDisplayDefaults;
  return nextDocument;
}

export type { InstrumentNameDisplayPolicy, InstrumentNameDisplaySettings };
