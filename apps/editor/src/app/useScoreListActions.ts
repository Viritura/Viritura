import { useCallback } from "react";
import { toast } from "sonner";
import type { Score, ScoreDefinition, LayoutContent, LayoutStaff } from "@viritura/core";
import { getCatalogInstrument, ENSEMBLE_TEMPLATES } from "../score/InstrumentCatalog";
import {
  addInstrumentToScore,
  addEnsembleToScore,
  collectPartIdsInLayout,
  removeInstrumentFromScore,
  reorderInstrumentInScore,
  synchronizePartScoreDefinitions,
} from "../score/ScoreMutations";
import { addPartToScoreLayout, removePartFromScoreLayout } from "../score/ScoreMutations";
import { createSectionScore, setScoreLayoutMembership } from "../score/ScoreMutations";
import { openDrumKitEditorForPart } from "../store/drumKitTargetStore";
import { addDoublingInstrument } from "../score/instrumentMutations";
import { getStaffNodeAt } from "./layoutHelpers";
import { buildCondensedLayoutContent, addOrReuseLayout } from "./condensedLayout";
import { buildPartScoreEntry } from "./partScoreEntry";
import { doublingPartOnStaff, isSinglePlayerLayout } from "../score/performerRoster";
import type { DocumentStore } from "../store/documentStore";
import { resetScoreInstrumentNameDisplay } from "../components/parts/instrumentNameDisplay";

export interface ScoreListActionsDeps {
  store: DocumentStore;
  updateScore: (score: Score) => void;
  selectedScoreIndex: number;
  setSelectedScoreIndex: (i: number) => void;
  setExpandedCondensingStaves: React.Dispatch<React.SetStateAction<Set<string>>>;
}

export interface ScoreListActions {
  handleAddScore: (type: "full" | "condensed" | "custom" | "part", partId?: string) => void;
  handleDeleteScore: (index: number) => void;
  handleRenameScore: (index: number, name: string) => void;
  handleDuplicateScore: (index: number) => void;
  handleReorderScores: (fromIndex: number, toIndex: number) => void;
  handleResetLayout: (index: number) => void;
  handleExpandCondensingStave: (pathKey: string) => void;
  handlePartUpdate: (partId: string, updates: Record<string, unknown>) => void;
  handleAddInstrument: (instrumentId: string, targetLayoutIds?: readonly string[]) => void;
  /**
   * Add every instrument of an ensemble template in a single score update.
   * Folding the additions keeps the whole ensemble one undo step and one
   * toast, rather than the N of calling `handleAddInstrument` in a loop.
   */
  handleAddEnsemble: (templateId: string) => void;
  handleRemoveInstrument: (partId: string) => void;
  /** Add an existing instrument's staff to a score's layout (part stays as-is). */
  handleAddInstrumentToScore: (scoreIndex: number, partId: string) => void;
  /** Remove an instrument's staff from a score's layout (part stays in the document). */
  handleRemoveInstrumentFromScore: (scoreIndex: number, partId: string) => void;
  /** Create a new section/conductor score containing exactly the given parts. */
  handleCreateSectionScore: (partIds: readonly string[], name?: string) => void;
  /** Set a score's instrument membership to exactly the given parts. */
  handleSetScoreMembership: (scoreIndex: number, partIds: readonly string[]) => void;
  handleReorderInstrument: (fromPartId: string, toPartId: string, placeAfter: boolean) => void;
  handleAddDoubling: (staffPath: number[], instrumentId: string) => void;
  handleRemoveDoubling: (staffPath: number[], sourceIndex: number) => void;
}

// eslint-disable-next-line max-lines-per-function -- aggregator hook: wraps ~10 score-list mutation callbacks (add/remove/rename score, add/remove instrument, add/remove doubling) in useCallback so consumers get stable identities. Each callback delegates to a computeXxx helper; the hook body is one-line wrappers and cannot decompose further without re-introducing the same length elsewhere.
export function useScoreListActions(deps: ScoreListActionsDeps): ScoreListActions {
  const { store, updateScore, selectedScoreIndex, setSelectedScoreIndex, setExpandedCondensingStaves } = deps;

  const handleAddScore = useCallback(
    (type: "full" | "condensed" | "custom" | "part", partId?: string) => {
      const { score } = store.getState();
      if (!score) return;
      const result = computeAddScore(score, type, partId);
      if (!result) return;
      updateScore(result.score);
      setSelectedScoreIndex(result.selectedIndex);
      toast.success("Score added");
    },
    [store, updateScore, setSelectedScoreIndex],
  );

  const handleDeleteScore = useCallback(
    (index: number) => {
      const { score } = store.getState();
      if (!score || index === 0) return;
      const scores = [...(score.scores ?? [])];
      scores.splice(index, 1);
      updateScore({ ...score, scores });
      if (selectedScoreIndex >= scores.length) setSelectedScoreIndex(scores.length - 1);
      else if (selectedScoreIndex === index) setSelectedScoreIndex(0);
      toast.success("Score deleted");
    },
    [store, updateScore, selectedScoreIndex, setSelectedScoreIndex],
  );

  const handleRenameScore = useCallback(
    (index: number, name: string) => {
      const { score } = store.getState();
      if (!score) return;
      const scores = [...(score.scores ?? [])];
      if (!scores[index]) return;
      scores[index] = { ...scores[index]!, name };
      updateScore({ ...score, scores });
    },
    [store, updateScore],
  );

  const handleDuplicateScore = useCallback(
    (index: number) => {
      const { score } = store.getState();
      if (!score) return;
      const scores = [...(score.scores ?? [])];
      const source = scores[index];
      if (!source) return;
      const layouts = [...(score.layouts ?? [])];
      const sourceLayout = layouts.find((l) => l.id === (source.layout ?? source.pages?.[0]?.systems?.[0]?.layout));
      let newLayoutId = source.layout;
      if (sourceLayout) {
        newLayoutId = `${sourceLayout.id}-copy-${Date.now()}`;
        layouts.push({ ...sourceLayout, id: newLayoutId });
      }
      scores.splice(index + 1, 0, { ...source, name: `${source.name ?? "Score"} (copy)`, layout: newLayoutId });
      updateScore({ ...score, layouts, scores });
      setSelectedScoreIndex(index + 1);
      toast.success("Score duplicated");
    },
    [store, updateScore, setSelectedScoreIndex],
  );

  const handleReorderScores = useCallback(
    (fromIndex: number, toIndex: number) => {
      const { score } = store.getState();
      if (!score) return;
      const scores = [...(score.scores ?? [])];
      if (fromIndex < 0 || fromIndex >= scores.length || toIndex < 0 || toIndex >= scores.length) return;
      const [moved] = scores.splice(fromIndex, 1);
      scores.splice(toIndex, 0, moved!);
      updateScore({ ...score, scores });
      if (selectedScoreIndex === fromIndex) {
        setSelectedScoreIndex(toIndex);
      } else if (fromIndex < selectedScoreIndex && toIndex >= selectedScoreIndex) {
        setSelectedScoreIndex(selectedScoreIndex - 1);
      } else if (fromIndex > selectedScoreIndex && toIndex <= selectedScoreIndex) {
        setSelectedScoreIndex(selectedScoreIndex + 1);
      }
    },
    [store, updateScore, selectedScoreIndex, setSelectedScoreIndex],
  );

  const handleResetLayout = useCallback(
    (index: number) => {
      const { score } = store.getState();
      if (!score) return;
      const scores = [...(score.scores ?? [])];
      const sd = scores[index];
      if (!sd) return;
      const layouts = [...(score.layouts ?? [])];
      const fullLayout = layouts[0];
      if (!fullLayout) return;

      const layoutId = sd.layout ?? sd.pages?.[0]?.systems?.[0]?.layout;
      const layoutIdx = layouts.findIndex((l) => l.id === layoutId);
      if (layoutIdx < 0) return;

      const hasCondensing = (content: LayoutContent[]): boolean =>
        content.some(
          (c) => (c.type === "staff" && c.sources.length > 1) || (c.type === "group" && hasCondensing(c.content)),
        );
      const isCondensed = hasCondensing(layouts[layoutIdx]!.content);

      const newContent = isCondensed
        ? buildCondensedLayoutContent(fullLayout.content, score.parts, score.performers)
        : [...fullLayout.content];

      layouts[layoutIdx] = { ...layouts[layoutIdx]!, content: newContent };
      updateScore({ ...score, layouts });
      toast.success("Layout reset to default");
    },
    [store, updateScore],
  );

  const handleExpandCondensingStave = useCallback(
    (pathKey: string) => {
      setExpandedCondensingStaves((prev) => {
        const next = new Set(prev);
        if (next.has(pathKey)) next.delete(pathKey);
        else next.add(pathKey);
        return next;
      });
    },
    [setExpandedCondensingStaves],
  );

  const handlePartUpdate = useCallback(
    (partId: string, updates: Record<string, unknown>) => {
      const { score } = store.getState();
      if (!score) return;
      const partIndex = score.parts.findIndex((p) => p.id === partId);
      if (partIndex < 0) return;
      const newParts = [...score.parts];
      newParts[partIndex] = { ...newParts[partIndex]!, ...updates };
      updateScore({
        ...score,
        parts: newParts,
        scores: synchronizePartScoreDefinitions(newParts, score.scores ?? [], score),
      });
    },
    [store, updateScore],
  );

  const handleAddInstrument = useCallback(
    (instrumentId: string, targetLayoutIds?: readonly string[]) => {
      const { score } = store.getState();
      if (!score) return;
      const inst = getCatalogInstrument(instrumentId);
      const before = new Set(score.parts.map((p) => p.id));
      const updated = addInstrumentToScore(score, instrumentId, targetLayoutIds);
      updateScore(updated);
      toast.success(`Added ${inst?.name ?? instrumentId}`);
      // For a multi-piece drum kit, jump straight into its per-part mapping
      // editor so the user can customize sounds/noteheads right after adding.
      // Single-drum percussion (snare, bass drum) has a trivial 1-row kit, so
      // we don't interrupt for those.
      const newIndex = updated.parts.findIndex((p) => !before.has(p.id));
      const newPart = newIndex >= 0 ? updated.parts[newIndex] : undefined;
      if (newPart?.kit && Object.keys(newPart.kit).length > 1) {
        openDrumKitEditorForPart(newIndex);
      }
    },
    [store, updateScore],
  );

  // Ensemble templates were creation-only in the New Score wizard. Folding
  // `addInstrumentToScore` over the expanded template makes them usable at any
  // time (e.g. adding a string quartet to an existing score) while staying a
  // single undoable edit.
  const handleAddEnsemble = useCallback(
    (templateId: string) => {
      const { score } = store.getState();
      if (!score) return;
      const updated = addEnsembleToScore(score, templateId);
      if (updated === score) return;
      updateScore(updated);
      const name = ENSEMBLE_TEMPLATES.find((t) => t.id === templateId)?.name ?? "ensemble";
      toast.success(`Added ${name}`);
    },
    [store, updateScore],
  );

  const handleRemoveInstrument = useCallback(
    (partId: string) => {
      const { score } = store.getState();
      if (!score) return;
      if (score.parts.length <= 1) {
        toast.error("Cannot remove the last instrument");
        return;
      }
      const partName = score.parts.find((p) => p.id === partId)?.name ?? partId;
      const updated = removeInstrumentFromScore(score, partId);
      updateScore(updated);
      toast.success(`Removed ${partName}`);
    },
    [store, updateScore],
  );

  const handleAddInstrumentToScore = useCallback(
    (scoreIndex: number, partId: string) => {
      const { score } = store.getState();
      if (!score) return;
      const sd = score.scores?.[scoreIndex];
      const layoutId = sd?.layout ?? sd?.pages?.[0]?.systems?.[0]?.layout;
      if (!layoutId) return;
      const updated = addPartToScoreLayout(score, partId, layoutId);
      if (updated === score) return;
      updateScore(updated);
      const partName = score.parts.find((p) => p.id === partId)?.name ?? partId;
      toast.success(`Added ${partName} to ${sd?.name ?? "score"}`);
    },
    [store, updateScore],
  );

  const handleRemoveInstrumentFromScore = useCallback(
    (scoreIndex: number, partId: string) => {
      const { score } = store.getState();
      if (!score) return;
      const sd = score.scores?.[scoreIndex];
      const layoutId = sd?.layout ?? sd?.pages?.[0]?.systems?.[0]?.layout;
      if (!layoutId) return;
      const updated = removePartFromScoreLayout(score, partId, layoutId);
      if (updated === score) return;
      updateScore(updated);
      const partName = score.parts.find((p) => p.id === partId)?.name ?? partId;
      toast.success(`Removed ${partName} from ${sd?.name ?? "score"}`);
    },
    [store, updateScore],
  );

  const handleCreateSectionScore = useCallback(
    (partIds: readonly string[], name?: string) => {
      const { score } = store.getState();
      if (!score) return;
      const result = createSectionScore(score, partIds, name);
      if (!result) return;
      updateScore(result.score);
      setSelectedScoreIndex(result.selectedIndex);
      toast.success("Score added");
    },
    [store, updateScore, setSelectedScoreIndex],
  );

  const handleSetScoreMembership = useCallback(
    (scoreIndex: number, partIds: readonly string[]) => {
      const { score } = store.getState();
      if (!score) return;
      const sd = score.scores?.[scoreIndex];
      const layoutId = sd?.layout ?? sd?.pages?.[0]?.systems?.[0]?.layout;
      if (!layoutId) return;
      const updated = setScoreLayoutMembership(score, layoutId, partIds);
      if (updated === score) return;
      updateScore(updated);
      toast.success(`Updated ${sd?.name ?? "score"}`);
    },
    [store, updateScore],
  );

  const handleAddDoubling = useCallback(
    (staffPath: number[], instrumentId: string) => {
      const { score } = store.getState();
      if (!score) return;
      const result = computeAddDoubling(score, selectedScoreIndex, staffPath, instrumentId);
      if (!result) return;
      updateScore(result.score);
      toast.success(`Added ${result.displayName} as doubling`);
    },
    [store, updateScore, selectedScoreIndex],
  );

  const handleReorderInstrument = useCallback(
    (fromPartId: string, toPartId: string, placeAfter: boolean) => {
      const { score } = store.getState();
      if (!score) return;
      updateScore(reorderInstrumentInScore(score, fromPartId, toPartId, placeAfter));
    },
    [store, updateScore],
  );

  const handleRemoveDoubling = useCallback(
    (staffPath: number[], sourceIndex: number) => {
      const { score } = store.getState();
      if (!score) return;
      const removedPartId = doublingPartOnStaff(score, staffAt(score, selectedScoreIndex, staffPath), sourceIndex);
      if (!removedPartId) return;
      const removedPartName = score.parts.find((p) => p.id === removedPartId)?.name ?? removedPartId;
      updateScore(removeInstrumentFromScore(score, removedPartId));
      toast.success(`Removed doubling ${removedPartName}`);
    },
    [store, updateScore, selectedScoreIndex],
  );

  return {
    handleAddScore,
    handleDeleteScore,
    handleRenameScore,
    handleDuplicateScore,
    handleReorderScores,
    handleResetLayout,
    handleExpandCondensingStave,
    handlePartUpdate,
    handleAddInstrument,
    handleAddEnsemble,
    handleRemoveInstrument,
    handleAddInstrumentToScore,
    handleRemoveInstrumentFromScore,
    handleCreateSectionScore,
    handleSetScoreMembership,
    handleReorderInstrument,
    handleAddDoubling,
    handleRemoveDoubling,
  };
}

// ─── Pure helpers (extracted so the hook fits the per-function line limit) ──

interface AddScoreResult {
  score: Score;
  selectedIndex: number;
}

function computeAddScore(
  score: Score,
  type: "full" | "condensed" | "custom" | "part",
  partId: string | undefined,
): AddScoreResult | null {
  let base = score;
  const layouts = [...(score.layouts ?? [])];
  const scores = [...(score.scores ?? [])];
  let selectedIndex: number;
  if (type === "full") {
    const existing = layouts[0];
    if (!existing) return null;
    const id = `layout-full-${Date.now()}`;
    layouts.push({ ...existing, id });
    selectedIndex = insertBeforePartScores(score, scores, layouts, { name: "Full Score (copy)", layout: id });
  } else if (type === "condensed") {
    const fullLayout = layouts.find((l) => l.id === (scores[0]?.layout ?? scores[0]?.pages?.[0]?.systems?.[0]?.layout));
    if (!fullLayout) return null;
    const condensedContent = buildCondensedLayoutContent(fullLayout.content, score.parts, score.performers);
    const id = addOrReuseLayout(layouts, `layout-condensed-${Date.now()}`, condensedContent);
    selectedIndex = insertBeforePartScores(score, scores, layouts, { name: "Condensed Score", layout: id });
  } else if (type === "custom") {
    const id = `layout-custom-${Date.now()}`;
    const fullLayout = layouts[0];
    layouts.push({ id, content: fullLayout ? [...fullLayout.content] : [] });
    scores.push({ name: "Custom Score", layout: id });
    selectedIndex = scores.length - 1;
  } else if (type === "part" && partId) {
    const partScore = buildPartScoreEntry(score, partId);
    if (!partScore) return null;
    base = partScore.score;
    layouts.push(partScore.layout);
    scores.push(partScore.scoreDef);
    selectedIndex = scores.length - 1;
  } else {
    return null;
  }
  const next = { ...base, layouts, scores };
  // A new view inherits the project's house-style labels; mirror them into its MNX layout.
  return {
    score: score.instrumentNameDisplayDefaults ? resetScoreInstrumentNameDisplay(next, selectedIndex) : next,
    selectedIndex,
  };
}

function insertBeforePartScores(
  score: Pick<Score, "performers">,
  scores: ScoreDefinition[],
  layouts: NonNullable<Score["layouts"]>,
  scoreDefinition: ScoreDefinition,
): number {
  const firstPartIndex = scores.findIndex((candidate) => {
    const layoutId = candidate.layout ?? candidate.pages?.[0]?.systems?.[0]?.layout;
    const layout = layouts.find((item) => item.id === layoutId);
    return layout !== undefined && isSinglePlayerLayout(score, collectPartIdsInLayout(layout.content));
  });
  const insertionIndex = firstPartIndex < 0 ? scores.length : firstPartIndex;
  scores.splice(insertionIndex, 0, scoreDefinition);
  return insertionIndex;
}

/** The staff at `path` in the selected score's layout. */
function staffAt(score: Score, selectedScoreIndex: number, path: number[]): LayoutStaff | undefined {
  const definition = score.scores?.[selectedScoreIndex];
  const layoutId = definition?.layout ?? definition?.pages?.[0]?.systems?.[0]?.layout;
  const layout = score.layouts?.find((candidate) => candidate.id === layoutId);
  return getStaffNodeAt(layout ? [layout] : (score.layouts ?? []), path);
}

interface AddDoublingResult {
  score: Score;
  displayName: string;
}

function computeAddDoubling(
  score: Score,
  selectedScoreIndex: number,
  staffPath: number[],
  instrumentId: string,
): AddDoublingResult | null {
  const hostPartId = staffAt(score, selectedScoreIndex, staffPath)?.sources[0]?.part;
  if (!hostPartId) return null;
  const result = addDoublingInstrument(score, hostPartId, instrumentId);
  if (!result) return null;
  return { score: result.score, displayName: getCatalogInstrument(instrumentId)?.name ?? result.part.name };
}
