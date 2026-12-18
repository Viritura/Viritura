/**
 * DocumentStore — Zustand-based document store.
 *
 * Replaces React Context for score state to enable selector-based subscriptions.
 * Components subscribe to only the slices they need via useDocumentStore(selector),
 * preventing the 2000+ component re-render cascade that Context causes.
 */

import {
  afterNextPaint,
  beginEditPresentation,
  markPerformance,
  measurePerformance,
  trackDeferredWork,
} from "@viritura/renderer";
import { createStore } from "zustand";
import { toast } from "sonner";
import type { Score, ScorePatch } from "@viritura/core";
import { applyPatchesToScore, patchAffectedMeasures } from "@viritura/core";
import { parseMnx, serializeMnx, DeltaSerializer } from "@viritura/format";
import { repairBeatCounts, type MeasureBeatInfo } from "../commands/measureValidation";
import { enrichInstrumentIdentities } from "../score/InstrumentCatalog";
import { getGlobalPerfTracker } from "@viritura/renderer";
// Disables Immer auto-freeze: updateScore repairs the produced score's parts.
import "../score/scoreClone";
import { LayoutCoalescer } from "./layoutCoalescer";
import { noteInputActions, useNoteInputStore, type CursorPosition } from "./noteInputStore";
import { reconcileScoreMixer } from "./mixerRoster";
import { invalidateLyricPresence } from "../lyrics";

export interface DocumentStoreState {
  // ── State ──
  score: Score | null;
  /** Latest command model. Updated synchronously without changing `score`, so
   * rapid commands compose correctly while React panels wait for paint. */
  workingScore: Score | null;
  mnxJson: string;
  savedMnxJson: string;
  dirty: boolean;
  fileName: string;
  /** Increments only when the open document changes, never for ordinary edits. */
  documentGeneration: number;
  /** Opaque identity of the latest working-score state, including unpublished edits. */
  scoreRevision: string;
  beatCountIssues: MeasureBeatInfo[];
  /** Note-input cursor captured synchronously before the latest user edit. */
  lastEditCursorBefore: CursorPosition | null;
  /**
   * Patches that produced the most recent `score`/`mnxJson` transition,
   * or `[]` for any state change that didn't go through the patch pipeline
   * (initial load, repair, paste-replace, etc.). The live-mode Y.Doc
   * bridge subscriber reads this to choose between the fast adapter
   * (`applyPatches`) and the schema-blind path (`setMnxJson`).
   */
  lastCommittedPatches: readonly ScorePatch[];
  /** Source of the latest score publication, used to keep remote edits from echoing to the CRDT. */
  lastChangeOrigin: "local" | "remote";
  /** Why the open document cannot be edited, or null when it is editable. Opening another document clears it. */
  readOnlyReason: string | null;

  // ── Actions ──
  /** Mark the open document read-only; edits are rejected until another document opens. */
  setReadOnly: (reason: string | null) => void;
  markSaved: (mnxJson: string, documentGeneration: number) => void;
  loadScoreFromUrl: (url: string) => Promise<void>;
  loadScore: (
    score: Score,
    fileName?: string,
    mnxJson?: string,
    preserveDocumentGeneration?: boolean,
    remote?: boolean,
  ) => void;
  updateScore: (
    score: Score,
    affectedMeasures?: { start: number; end: number },
    /**
     * If this update was produced by `applyPatchesToScore(prevScore, patches)`,
     * pass the same `patches` through. The live-mode subscriber consumes it
     * via `lastCommittedPatches` to drive the fast Y.Doc adapter. Omit for
     * non-patch transitions (load, repair, etc.); `lastCommittedPatches`
     * resets to `[]` in that case.
     */
    patches?: readonly ScorePatch[],
    options?: { remote?: boolean },
  ) => void;
  /** Apply a remote patch batch without recording local history or marking it dirty. */
  applyRemotePatches: (patches: readonly ScorePatch[]) => boolean;
  /**
   * Patch-IR dispatch path. Apply `patches` to the current score via the
   * Immer interpreter, broadcast them on the patch bus (so the live-mode
   * Y.Doc bridge can mirror them), and update store state. No-op when
   * `patches` is empty or there's no current score.
   *
   * This is the future-facing API for commands. Today only the `changePitch`
   * pilot routes through here; other commands still call `updateScore`
   * directly with a freshly cloned Score.
   */
  commitPatches: (patches: readonly ScorePatch[], affectedMeasures?: { start: number; end: number }) => void;
  /**
   * Whole-document replace path used to accept an MCP `preview.propose_mnx`
   * proposal. Parses and validates `mnxJson` through `parseMnx` (which throws
   * on schema violations), then routes the fresh score through `updateScore`
   * with no patch list — forcing a full structural relayout and marking the
   * document dirty. Throws if the document fails validation; callers keep the
   * proposal gate by invoking this only after manual or session auto-acceptance.
   */
  commitDocument: (mnxJson: string) => void;
  newScore: () => void;
  repairMeasures: () => void;
  dismissBeatCountWarnings: () => void;
}

export type DocumentStore = ReturnType<typeof createDocumentStore>;

export const SHARED_SETLIST_READ_ONLY = "Shared setlists are read-only. Save a copy, then open it to edit.";

const READ_ONLY_TOAST_ID = "read-only-document";

// Selectors evaluate this repeatedly for one published state, and comparing a
// freshly serialized multi-megabyte document with the saved one is O(length).
const unsavedByState = new WeakMap<DocumentStoreState, boolean>();

export function hasUnsavedChanges(state: DocumentStoreState): boolean {
  const cached = unsavedByState.get(state);
  if (cached !== undefined) return cached;
  const unsaved = state.mnxJson !== state.savedMnxJson || state.workingScore !== state.score;
  unsavedByState.set(state, unsaved);
  return unsaved;
}

function changedGlobalHarmony(previous: Score | null, next: Score, indices: readonly number[]): boolean {
  return indices.some(
    (index) =>
      previous?.global.measures[index]?.chordSymbols !== next.global.measures[index]?.chordSymbols &&
      JSON.stringify(previous?.global.measures[index]?.chordSymbols) !==
        JSON.stringify(next.global.measures[index]?.chordSymbols),
  );
}

// eslint-disable-next-line max-lines-per-function -- Zustand factory keeps document state and its mutation actions together.
export function createDocumentStore() {
  const deltaSerializer = new DeltaSerializer();
  let publishSequence = 0;
  const revisionScope = crypto.randomUUID();
  let revisionCounter = 0;
  const nextRevision = (): string => `${revisionScope}:${String(++revisionCounter)}`;

  // Drop-stale / latest-wins layout coalescer: keeps at most one layout
  // in-flight + one pending on the single layout worker, so a fast-typed burst
  // settles in ~2 computes instead of N serial ones. `buildPatch` extracts the
  // *latest* content for the unioned changed-measure set, so coalescing is
  // byte-identical to firing every edit (see layoutCoalescer.ts).
  const coalescer = new LayoutCoalescer(
    (global, part, timeSignatureSettings) => deltaSerializer.buildPatch(global, part, timeSignatureSettings),
    (json, patchInfo, documentLoad) => getGlobalPerfTracker().fastLayoutCallback?.(json, patchInfo, documentLoad),
  );

  // eslint-disable-next-line max-lines-per-function -- The Zustand initializer keeps document state and its mutation actions together.
  return createStore<DocumentStoreState>((set, get) => {
    const rejectReadOnly = (): boolean => {
      const reason = get().readOnlyReason;
      if (reason === null) return false;
      toast.info(reason, { id: READ_ONLY_TOAST_ID });
      return true;
    };
    return {
      // ── Initial state ──
      score: null,
      workingScore: null,
      mnxJson: "",
      savedMnxJson: "",
      dirty: false,
      fileName: "",
      documentGeneration: 0,
      scoreRevision: nextRevision(),
      beatCountIssues: [],
      lastEditCursorBefore: null,
      lastCommittedPatches: [],
      lastChangeOrigin: "local",
      readOnlyReason: null,

      // ── Actions ──
      setReadOnly: (readOnlyReason) => set({ readOnlyReason }),

      markSaved: (mnxJson, documentGeneration) => {
        if (get().documentGeneration === documentGeneration) set({ savedMnxJson: mnxJson });
      },

      loadScoreFromUrl: async (url: string) => {
        publishSequence += 1;
        const response = await fetch(url);
        if (!response.ok) {
          throw new Error(`Failed to load MNX file: ${response.status} ${response.statusText}`);
        }
        const jsonText = await response.text();
        let parsed = parseMnx(JSON.parse(jsonText));
        // Normalise on import so the very first edit doesn't trigger a flood of
        // "many changes across N parts" diffs from auto-repair (creating new
        // rest IDs to fix overfull/underfull measures). See loadScore().
        repairBeatCounts(parsed);
        // Backfill instrument identity from the catalog so audio playback
        // doesn't have to fall back to fuzzy name matching.
        enrichInstrumentIdentities(parsed);
        parsed = reconcileScoreMixer(parsed);
        const json = JSON.stringify(serializeMnx(parsed));
        // Prime the delta serializer so the first edit yields a real incremental
        // diff (see loadScore for the full rationale).
        deltaSerializer.invalidate();
        deltaSerializer.serialize(parsed);
        noteInputActions.setRhythmSource(null);
        set({
          score: parsed,
          workingScore: parsed,
          mnxJson: json,
          savedMnxJson: json,
          dirty: false,
          fileName: url,
          documentGeneration: get().documentGeneration + 1,
          scoreRevision: nextRevision(),
          beatCountIssues: [],
          lastCommittedPatches: [],
          lastChangeOrigin: "local",
          readOnlyReason: null,
        });
        // A new document supersedes any in-flight/pending coalesced layout.
        coalescer.reset();
      },

      loadScore: (
        source: Score,
        name?: string,
        preSerializedJson?: string,
        preserveDocumentGeneration = false,
        remote = false,
      ) => {
        publishSequence += 1;
        const scoreRevision = nextRevision();
        const newScore = reconcileScoreMixer(source);
        // Auto-repair on load so subsequent edits don't surface a spurious
        // "27 changes across 22 parts" history entry the moment a user touches
        // anything. `updateScore` runs `repairBeatCounts` after every edit, and
        // any new rest events it inserts get fresh IDs from `generateEventId()`
        // — those IDs differ from whatever the source MNX (or our parser's
        // deterministic `auto-N` scheme) used for the original events, which
        // makes the semantic-diff engine count every truncated/padded measure
        // as a discrete change. By repairing once on load, the stored mnxJson
        // is already in the post-repair shape, so the first user edit yields a
        // diff that contains only the user's actual change.
        const repairs = repairBeatCounts(newScore);
        invalidateLyricPresence(newScore);
        // Backfill catalog metadata without replacing existing identities (idempotent).
        const enriched = enrichInstrumentIdentities(newScore);
        // Repairs, enrichment, or mixer cleanup make the caller's preSerializedJson stale.
        const json =
          repairs > 0 || enriched > 0 || newScore !== source || !preSerializedJson
            ? JSON.stringify(serializeMnx(newScore))
            : preSerializedJson;
        // Prime the delta serializer's per-measure/structural caches against the
        // loaded score so the FIRST edit produces a real incremental diff. Without
        // this, the first `serialize()` sees cold caches and reports EVERY measure
        // + structural field as changed → `structuralChange: true` → a full layout
        // on the first keystroke (which also reseeds the engine's patch state).
        const perf = getGlobalPerfTracker();
        // Undo/redo restores the same document the engine already retains. When
        // the worker is idle, diff the restored snapshot against the serializer
        // caches (its JSON fallback handles the fresh object identities) and
        // patch only the changed measures instead of rebuilding every chunk.
        // A busy coalescer may hold edits the engine has not seen yet, so that
        // case keeps the full-layout reset below.
        const restoreDelta =
          preserveDocumentGeneration && perf.fastLayoutCallback && coalescer.idle
            ? deltaSerializer.serialize(newScore)
            : undefined;
        if (!restoreDelta) {
          deltaSerializer.invalidate();
          deltaSerializer.serialize(newScore);
        }
        const restorePatchEligible =
          restoreDelta !== undefined &&
          !restoreDelta.structuralChange &&
          (restoreDelta.changedGlobalMeasures.length > 0 ||
            restoreDelta.changedPartMeasures.size > 0 ||
            restoreDelta.timeSignatureSettingsChange);

        if (!preserveDocumentGeneration) noteInputActions.setRhythmSource(null);
        if (perf.fastLayoutCallback) {
          // Dispatch against the loaded model, just as updateScore dispatches
          // against workingScore before publishing its React-visible snapshot.
          set({ workingScore: newScore, scoreRevision });
          if (restorePatchEligible) {
            coalescer.submit({
              json,
              fallbackJson: () => json,
              changedGlobalMeasures: restoreDelta.changedGlobalMeasures,
              changedPartMeasures: restoreDelta.changedPartMeasures,
              structuralChange: false,
              timeSignatureSettingsChange: restoreDelta.timeSignatureSettingsChange,
            });
          } else {
            // A new document supersedes any in-flight/pending coalesced layout;
            // reset, then fire its full layout through the coalescer so a fast
            // first edit during a slow cold load still coalesces behind it.
            coalescer.reset();
            coalescer.submit({
              json,
              changedGlobalMeasures: [],
              changedPartMeasures: new Map(),
              structuralChange: true,
              timeSignatureSettingsChange: false,
              // A different document must rebuild the canvas's per-document
              // state (score info, views, content size); a history restore
              // keeps it and only needs its layout routed from the new model.
              documentLoad: !preserveDocumentGeneration,
            });
          }
        }

        set({
          score: newScore,
          workingScore: newScore,
          mnxJson: json,
          ...(!preserveDocumentGeneration ? { savedMnxJson: json } : {}),
          ...(remote ? {} : { dirty: false }),
          fileName: name ?? "",
          documentGeneration: get().documentGeneration + (preserveDocumentGeneration ? 0 : 1),
          scoreRevision,
          beatCountIssues: [],
          lastCommittedPatches: [],
          lastChangeOrigin: remote ? "remote" : "local",
          ...(!preserveDocumentGeneration ? { readOnlyReason: null } : {}),
        });
      },

      updateScore: (
        newScore: Score,
        affectedMeasures?: { start: number; end: number },
        patches?: readonly ScorePatch[],
        options: { remote?: boolean } = {},
      ) => {
        if (!options.remote && rejectReadOnly()) return;
        newScore = reconcileScoreMixer(newScore);
        const perf = getGlobalPerfTracker();
        const sequence = ++publishSequence;
        const previousScore = get().workingScore ?? get().score;
        const cursorBeforeEdit = useNoteInputStore.getState().cursorPosition;
        const publicationMetadata = options.remote
          ? { lastChangeOrigin: "remote" as const, lastCommittedPatches: [] }
          : {
              lastChangeOrigin: "local" as const,
              lastCommittedPatches: patches ?? [],
              dirty: true,
              lastEditCursorBefore: cursorBeforeEdit,
            };
        // Commands submitted while the worker is busy must compose against this
        // latest model, but changing only `workingScore` does not invalidate the
        // React-visible `score` selector tree.
        set({
          workingScore: newScore,
          scoreRevision: nextRevision(),
          lastChangeOrigin: options.remote ? "remote" : "local",
        });
        perf.markEditStart();
        markPerformance("viritura:edit-start");
        try {
          const m = measurePerformance("viritura:command-processing", "viritura:input-event", "viritura:edit-start");
          perf.commandProcessingMs = m.duration;
        } catch {
          /* no input-event mark for programmatic calls */
        }

        const repairT0 = performance.now();
        // Scope the per-edit beat-count repair to the touched measure range.
        // Most call sites pass `affectedMeasures` directly; for the rest, fall
        // back to the range derived from the patch list so we don't silently
        // run an O(score) repair scan after every edit on a long score.
        const repairRange = affectedMeasures ?? (patches ? (patchAffectedMeasures(patches) ?? undefined) : undefined);
        const repaired = options.remote ? 0 : repairBeatCounts(newScore, repairRange);
        if (options.remote || repaired > 0) invalidateLyricPresence(newScore, repairRange);
        const repairMs = performance.now() - repairT0;
        if (repairMs > 0.5) {
          console.debug(`[Viritura] Beat count repair: ${repairMs.toFixed(1)}ms`);
        }

        markPerformance("viritura:serialize-start");
        const t0 = performance.now();
        const result = deltaSerializer.prepare(newScore);
        let json: string | null = null;
        const publishedJson = (): string => (json ??= deltaSerializer.assemble(newScore));
        // A patch failure may resolve after a newer edit has updated the mutable
        // delta caches. Build fallback directly from this edit's immutable score
        // snapshot so recovery can never mix generations.
        const fallbackJson = (): string => JSON.stringify(serializeMnx(newScore));
        perf.serializeMs = performance.now() - t0;
        markPerformance("viritura:serialize-end");
        measurePerformance("viritura:serialize", "viritura:serialize-start", "viritura:serialize-end");

        // Harmony entry can commit another change before the worker finishes.
        // Record each commit immediately; visual publication still waits for paint.
        if (result.structuralChange || changedGlobalHarmony(previousScore, newScore, result.changedGlobalMeasures)) {
          set({
            mnxJson: publishedJson(),
            ...publicationMetadata,
          });
        }

        let layoutDone: Promise<void> | null = null;
        let finishPresentation: (() => void) | undefined;
        if (perf.fastLayoutCallback) {
          finishPresentation = beginEditPresentation();
          const hasMeasureChanges = result.changedGlobalMeasures.length > 0 || result.changedPartMeasures.size > 0;
          const patchEligible = !result.structuralChange && (hasMeasureChanges || result.timeSignatureSettingsChange);
          // Coalesce onto the single layout worker: fire now if idle, else fold
          // into the pending request (latest JSON wins, changed measures unioned).
          // The coalescer rebuilds the patch from the latest serializer cache at
          // fire time, so dropping an intermediate edit's layout never drops its
          // content (see layoutCoalescer.ts).
          layoutDone = coalescer.submit({
            json: patchEligible ? "" : publishedJson(),
            fallbackJson: patchEligible ? fallbackJson : undefined,
            changedGlobalMeasures: result.changedGlobalMeasures,
            changedPartMeasures: result.changedPartMeasures,
            structuralChange: result.structuralChange,
            timeSignatureSettingsChange: result.timeSignatureSettingsChange,
          });
        }
        const publish = (): void => {
          // Latest-wins: an older layout completion cannot publish an
          // intermediate React tree after a newer command was submitted.
          if (sequence !== publishSequence) return;
          // Successful patch layout never consumes the full document. Assemble
          // it only after authoritative paint, immediately before publication.
          const jsonForPublication = publishedJson();
          set({
            score: newScore,
            workingScore: newScore,
            mnxJson: jsonForPublication,
            ...publicationMetadata,
          });
          markPerformance("viritura:setState-done");
          try {
            measurePerformance("viritura:updateScore", "viritura:edit-start", "viritura:setState-done");
          } catch {
            /* */
          }
        };
        if (layoutDone) {
          const publication = trackDeferredWork("score-publication");
          void layoutDone.then(
            () =>
              afterNextPaint(() => {
                try {
                  publication.run(publish);
                } finally {
                  finishPresentation?.();
                }
              }),
            (error: unknown) => {
              publication.cancel();
              finishPresentation?.();
              console.error("[Document] Edit layout failed:", error);
              toast.error("Score update failed", {
                description: error instanceof Error ? error.message : String(error),
              });
            },
          );
        } else publish();
      },

      commitPatches: (patches, affectedMeasures) => {
        if (patches.length === 0) return;
        if (rejectReadOnly()) return;
        const score = get().workingScore;
        if (!score) return;

        const newScore = applyPatchesToScore(score, patches);
        get().updateScore(newScore, affectedMeasures, patches);
      },

      applyRemotePatches: (patches) => {
        if (patches.length === 0) return false;
        const score = get().workingScore ?? get().score;
        if (!score) return false;
        const nextScore = applyPatchesToScore(score, patches);
        get().updateScore(nextScore, patchAffectedMeasures(patches) ?? undefined, patches, { remote: true });
        return true;
      },

      commitDocument: (mnxJson: string) => {
        // parseMnx runs the schema assertion and throws on any violation, so an
        // invalid document can never reach updateScore. enrichInstrumentIdentities
        // mirrors loadScore (idempotent). No patch list → full structural relayout.
        const readOnlyReason = get().readOnlyReason;
        if (readOnlyReason !== null) throw new Error(readOnlyReason);
        const parsed = parseMnx(JSON.parse(mnxJson) as unknown);
        enrichInstrumentIdentities(parsed);
        get().updateScore(parsed);
      },

      repairMeasures: () => {
        if (rejectReadOnly()) return;
        const score = get().workingScore;
        if (!score) return;
        const newScoreCopy = { ...score };
        if (repairBeatCounts(newScoreCopy) > 0) {
          const json = JSON.stringify(serializeMnx(newScoreCopy));
          set({
            score: newScoreCopy,
            workingScore: newScoreCopy,
            mnxJson: json,
            dirty: true,
            scoreRevision: nextRevision(),
            lastCommittedPatches: [],
            lastChangeOrigin: "local",
          });
        }
        set({ beatCountIssues: [] });
      },

      dismissBeatCountWarnings: () => {
        set({ beatCountIssues: [] });
      },

      newScore: () => {
        noteInputActions.setRhythmSource(null);
        publishSequence += 1;
        deltaSerializer.invalidate();
        set({
          score: null,
          workingScore: null,
          mnxJson: "",
          savedMnxJson: "",
          dirty: false,
          fileName: "",
          documentGeneration: get().documentGeneration + 1,
          scoreRevision: nextRevision(),
          beatCountIssues: [],
          lastCommittedPatches: [],
          lastChangeOrigin: "local",
          readOnlyReason: null,
        });
      },
    };
  });
}
