/**
 * Consolidated keyboard handler for the Viritura editor.
 *
 * ALL keyboard shortcuts are registered through `KeyboardRegistry`. The
 * registry detects (key, context) conflicts at startup and dispatches via
 * a single window listener.
 *
 * Bindings live in `editorBindings.ts`. Sub-handlers (note-input, normal-mode,
 * navigation) live in their own files and are reused as-is.
 *
 * Modal dialogs (JumpBar, LyricInput, etc.) intentionally use their own
 * capture-phase listeners — they're modal-scoped, not editor shortcuts.
 */

import { useCallback, useEffect, useMemo, useRef, type RefObject } from "react";
import { pitchToMidi, type Score } from "@viritura/core";
import { useNoteInput } from "../store/noteInputStore";
import { useSelection, useSelectionActions } from "../store/selectionStore";
import { useDocument, useDocumentActions, useDocumentStoreApi } from "../store/DocumentContext";
import { useHistoryStore } from "../store/historyStore";
import { latestPlaybackActions } from "@viritura/playback";
import type { ScoreCanvasHandle } from "../components/ScoreCanvas";
import { buildNavigationIndex, reuseNavigationIndex, type NavigationIndex } from "../navigation/NavigationIndex";
import { selectAllRange } from "../store/selectionUtils";
import type { KeyboardHandlerContext } from "./types";
import { keyboardRegistry } from "./KeyboardRegistry";
import { buildEditorBindings } from "./editorBindings";
import {
  adoptJustEnteredChord,
  handleMidiChordEntry,
  observeNoteInputCursor,
  stepPastHeldChord,
} from "./noteEntryHandler";
import { moveNoteInputCursor } from "./noteInputHandlers";

// ═══════════════════════════════════════════
// Config interface
// ═══════════════════════════════════════════

export interface EditorKeyboardConfig {
  canvasRef: RefObject<ScoreCanvasHandle | null>;
  currentZoom: number;
  suspendEditorInput?: boolean;
  /** Index of the active score tab (used to resolve the active layout). */
  selectedScoreIndex?: number;
  onNewScore: () => void;
  onShowHelp: () => void;
  onOpenFile: () => void;
  onOpenMnxFile?: () => void;
  onSave: () => void;
  onSaveAs: () => void;
  onCopy: () => void;
  onCut: () => void;
  onPaste: () => void;
  onPasteMerge?: () => void;
  onToggleRepeatStart?: () => void;
  onToggleRepeatEnd?: () => void;
  onEditEnding?: () => void;
  onCycleBarline?: () => void;
  onInsertClef?: () => void;
  onOpenRadialMenu?: (category: import("../radialMenu").RadialMenuCategory) => void;
  onSetTempo?: () => void;
  onAddStaffText?: () => void;
  onEnterLyrics?: () => void;
  onAddChordSymbol?: () => void;
  onTogglePanels?: () => void;
  onToggleCondensingPopover?: () => void;
  onOpenJumpBar?: () => void;
  onRepeat?: () => void;
  onPreviousScoreOrPart?: () => void;
  onNextScoreOrPart?: () => void;
  onOpenPublish?: () => void;
}

interface CtxBindings {
  updateScore: KeyboardHandlerContext["updateScore"];
  commitPatches: KeyboardHandlerContext["commitPatches"];
  selectElement: KeyboardHandlerContext["selectElement"];
  selectRange: KeyboardHandlerContext["selectRange"];
  extendSelection: KeyboardHandlerContext["extendSelection"];
  clearSelection: KeyboardHandlerContext["clearSelection"];
  toggleNoteInput: KeyboardHandlerContext["toggleNoteInput"];
  setDuration: KeyboardHandlerContext["setDuration"];
  toggleRest: KeyboardHandlerContext["toggleRest"];
  toggleDot: KeyboardHandlerContext["toggleDot"];
  incrementDot: KeyboardHandlerContext["incrementDot"];
  setGraceType: KeyboardHandlerContext["setGraceType"];
  toggleGraceActive: KeyboardHandlerContext["toggleGraceActive"];
  toggleSlur: KeyboardHandlerContext["toggleSlur"];
  toggleTie: KeyboardHandlerContext["toggleTie"];
  setLastPitch: KeyboardHandlerContext["setLastPitch"];
  setSlurStart: KeyboardHandlerContext["setSlurStart"];
  clearSlurStart: KeyboardHandlerContext["clearSlurStart"];
  setVoice: KeyboardHandlerContext["setVoice"];
  setAccidental: KeyboardHandlerContext["setAccidental"];
  toggleChordLock: KeyboardHandlerContext["toggleChordLock"];
  setChordLock: KeyboardHandlerContext["setChordLock"];
  setRhythmSource: KeyboardHandlerContext["setRhythmSource"];
  undo: KeyboardHandlerContext["undo"];
  redo: KeyboardHandlerContext["redo"];
  previewPitch: KeyboardHandlerContext["previewPitch"];
  previewMidi: KeyboardHandlerContext["previewMidi"];
}

function syncCtxBindings(ctx: KeyboardHandlerContext, b: CtxBindings): void {
  ctx.updateScore = b.updateScore;
  ctx.commitPatches = b.commitPatches;
  ctx.selectElement = b.selectElement;
  ctx.selectRange = b.selectRange;
  ctx.extendSelection = b.extendSelection;
  ctx.clearSelection = b.clearSelection;
  ctx.toggleNoteInput = b.toggleNoteInput;
  ctx.setDuration = b.setDuration;
  ctx.toggleRest = b.toggleRest;
  ctx.toggleDot = b.toggleDot;
  ctx.incrementDot = b.incrementDot;
  ctx.setGraceType = b.setGraceType;
  ctx.toggleGraceActive = b.toggleGraceActive;
  ctx.toggleSlur = b.toggleSlur;
  ctx.toggleTie = b.toggleTie;
  ctx.setLastPitch = b.setLastPitch;
  ctx.setSlurStart = b.setSlurStart;
  ctx.clearSlurStart = b.clearSlurStart;
  ctx.setVoice = b.setVoice;
  ctx.setAccidental = b.setAccidental;
  ctx.toggleChordLock = b.toggleChordLock;
  ctx.setChordLock = b.setChordLock;
  ctx.setRhythmSource = b.setRhythmSource;
  ctx.previewPitch = b.previewPitch;
  ctx.previewMidi = b.previewMidi;
  ctx.undo = b.undo;
  ctx.redo = b.redo;
}

function buildAppCallbacks(configRef: {
  current: EditorKeyboardConfig;
}): Parameters<typeof buildEditorBindings>[0]["appCallbacks"] {
  return {
    onShowHelp: () => configRef.current.onShowHelp(),
    onOpenJumpBar: () => configRef.current.onOpenJumpBar?.(),
    onOpenFile: () => configRef.current.onOpenFile(),
    onOpenMnxFile: () => configRef.current.onOpenMnxFile?.(),
    onOpenPublish: () => configRef.current.onOpenPublish?.(),
    onSave: () => configRef.current.onSave(),
    onSaveAs: () => configRef.current.onSaveAs(),
    onCopy: () => configRef.current.onCopy(),
    onCut: () => configRef.current.onCut(),
    onPaste: () => configRef.current.onPaste(),
    onPasteMerge: () => configRef.current.onPasteMerge?.(),
    onTogglePanels: () => configRef.current.onTogglePanels?.(),
    onToggleCondensingPopover: () => configRef.current.onToggleCondensingPopover?.(),
    onSetTempo: () => configRef.current.onSetTempo?.(),
    onAddStaffText: () => configRef.current.onAddStaffText?.(),
    onEnterLyrics: () => configRef.current.onEnterLyrics?.(),
    onAddChordSymbol: () => configRef.current.onAddChordSymbol?.(),
    onRepeat: () => configRef.current.onRepeat?.(),
    onPreviousScoreOrPart: () => configRef.current.onPreviousScoreOrPart?.(),
    onNextScoreOrPart: () => configRef.current.onNextScoreOrPart?.(),
    onOpenRadialMenu: (cat) => configRef.current.onOpenRadialMenu?.(cat),
  };
}

function installRegistry(
  noteInputStateRef: { current: { active: boolean } },
  configRef: { current: EditorKeyboardConfig },
): () => void {
  keyboardRegistry.setIsInputCallback(() => {
    const active = document.activeElement as HTMLElement | null;
    if (!active) return false;
    return (
      active.tagName === "INPUT" ||
      active.tagName === "TEXTAREA" ||
      active.tagName === "SELECT" ||
      active.isContentEditable
    );
  });
  keyboardRegistry.setContextCallback(() =>
    configRef.current.suspendEditorInput ? "global" : noteInputStateRef.current.active ? "noteInput" : "normal",
  );
  return keyboardRegistry.install();
}

// ═══════════════════════════════════════════
// Hook
// ═══════════════════════════════════════════

export interface EditorKeyboardActions {
  enterMidiNotes(midiNotes: readonly number[]): void;
  moveMidiCursor(direction: "left" | "right" | "up" | "down"): void;
}

export function useEditorKeyboard(config: EditorKeyboardConfig): EditorKeyboardActions {
  // ─── Context hooks ──────────────────────────────
  const {
    state: noteInputState,
    toggleNoteInput,
    setDuration,
    toggleRest,
    toggleDot,
    incrementDot,
    setGraceType,
    toggleGraceActive,
    setLastPitch,
    setCursor,
    setSlurStart,
    clearSlurStart,
    toggleSlur,
    toggleTie,
    toggleChordLock,
    setChordLock,
    setVoice,
    setAccidental,
    setRhythmSource,
  } = useNoteInput();
  const selection = useSelection();
  const { clearSelection, selectRange, selectElement, extendSelection } = useSelectionActions();
  const { score } = useDocument();
  const documentStore = useDocumentStoreApi();
  const { updateScore, commitPatches } = useDocumentActions();
  const undo = useHistoryStore((s) => s.undo);
  const redo = useHistoryStore((s) => s.redo);
  const { previewNote } = latestPlaybackActions;

  // ─── Refs (avoid stale closures) ────────────────
  const configRef = useRef(config);
  configRef.current = config;

  const noteInputStateRef = useRef(noteInputState);
  noteInputStateRef.current = noteInputState;

  const setCursorRef = useRef(setCursor);
  setCursorRef.current = setCursor;
  const docScoreRef = useRef(score);
  docScoreRef.current = score;
  const selectionRef = useRef(selection);
  selectionRef.current = selection;
  // Built on the first navigation keystroke per score, not on every edit.
  const navIndexRef = useRef<{ score: Score; index: NavigationIndex } | null>(null);

  // ─── Build handler context ──────────────────────
  const ctxRef = useRef<KeyboardHandlerContext>(null!);
  if (!ctxRef.current) {
    ctxRef.current = {
      getScore: () => documentStore.getState().workingScore,
      getSelection: () => selectionRef.current,
      getNavIndex: () => {
        const current = docScoreRef.current;
        if (!current) return null;
        if (navIndexRef.current?.score !== current) {
          const prev = navIndexRef.current;
          const index =
            (prev && reuseNavigationIndex(prev.score, prev.index, current)) ?? buildNavigationIndex(current);
          navIndexRef.current = { score: current, index };
        }
        return navIndexRef.current.index;
      },
      getNoteInput: () => {
        const s = noteInputStateRef.current;
        return {
          active: s.active,
          currentVoice: s.currentVoice,
          currentDuration: s.currentDuration,
          dotCount: s.dotCount,
          currentAccidental: s.currentAccidental,
          isRest: s.isRest,
          currentGraceType: s.currentGraceType,
          lastPitch: s.lastPitch,
          cursorPosition: s.cursorPosition,
          slurActive: s.slurActive,
          slurStartEventId: s.slurStartEventId,
          chordLock: s.chordLock,
          condensingRouting: s.condensingRouting,
          rhythmSource: s.rhythmSource,
          rhythmCopyOptions: s.rhythmCopyOptions,
        };
      },
      getConfig: () => configRef.current,
      updateScore,
      commitPatches,
      selectElement,
      selectRange,
      extendSelection,
      clearSelection,
      toggleNoteInput,
      setDuration,
      toggleRest,
      toggleDot,
      incrementDot,
      setGraceType,
      toggleGraceActive,
      toggleSlur,
      toggleTie,
      setLastPitch,
      setCursor: (pos) => setCursorRef.current(pos),
      setSlurStart,
      clearSlurStart,
      setVoice,
      setAccidental,
      toggleChordLock,
      setChordLock,
      setRhythmSource,
      previewPitch: (pitch, partIndex, position) =>
        previewNote(pitchToMidi(pitch), partIndex, 80, 400, undefined, position),
      previewMidi: (midiNote, partIndex, position) => previewNote(midiNote, partIndex, 80, 400, undefined, position),
      undo,
      redo,
      openRadialMenu: (cat) => configRef.current.onOpenRadialMenu?.(cat),
    };
  }
  const ctx = ctxRef.current;
  const previewPitch: KeyboardHandlerContext["previewPitch"] = (pitch, partIndex, position) =>
    previewNote(pitchToMidi(pitch), partIndex, 80, 400, undefined, position);
  const previewMidi: KeyboardHandlerContext["previewMidi"] = (midiNote, partIndex, position) =>
    previewNote(midiNote, partIndex, 80, 400, undefined, position);
  syncCtxBindings(ctx, {
    updateScore,
    commitPatches,
    selectElement,
    selectRange,
    extendSelection,
    clearSelection,
    toggleNoteInput,
    setDuration,
    toggleRest,
    toggleDot,
    incrementDot,
    setGraceType,
    toggleGraceActive,
    toggleSlur,
    toggleTie,
    setLastPitch,
    setSlurStart,
    clearSlurStart,
    setVoice,
    setAccidental,
    toggleChordLock,
    setChordLock,
    setRhythmSource,
    previewPitch,
    previewMidi,
    undo,
    redo,
  });
  const enterMidiNotes = useCallback((midiNotes: readonly number[]) => {
    if (configRef.current.suspendEditorInput) return;
    handleMidiChordEntry(midiNotes, ctxRef.current);
  }, []);

  // Cursor moves from any source (keys, clicks, navigation) invalidate chord adoption.
  useEffect(() => {
    observeNoteInputCursor(noteInputState.cursorPosition);
  }, [noteInputState.cursorPosition]);

  // Chord mode toggled from any control (Q or the toolbar): turning it on
  // adopts the note just entered; turning it off steps past the held chord.
  const chordModeRef = useRef({ locked: noteInputState.chordLock, active: noteInputState.active });
  useEffect(() => {
    const prev = chordModeRef.current;
    const { chordLock, active } = noteInputState;
    chordModeRef.current = { locked: chordLock, active };
    if (!active || chordLock === prev.locked) return;
    if (!chordLock) stepPastHeldChord(ctxRef.current);
    else if (prev.active) adoptJustEnteredChord(ctxRef.current);
  }, [noteInputState.chordLock, noteInputState.active]);
  const moveMidiCursor = useCallback((direction: "left" | "right" | "up" | "down") => {
    if (configRef.current.suspendEditorInput) return;
    moveNoteInputCursor(direction, ctxRef.current);
  }, []);

  // ─── Install registry + register bindings ──────
  useEffect(() => {
    const uninstall = installRegistry(noteInputStateRef, configRef);

    const bindings = buildEditorBindings({
      canvasRef: configRef.current.canvasRef,
      getCurrentZoom: () => configRef.current.currentZoom,
      ctx,
      appCallbacks: buildAppCallbacks(configRef),
      selectAll: () => {
        const sc = docScoreRef.current;
        if (!sc) return;
        const range = selectAllRange(sc);
        if (range) selectRange(range.startElementId, range.endElementId);
      },
      setVoice,
      toggleNoteInput,
      selectElement,
      clearSelection,
      undo,
      redo,
      setAccidental,
    });

    const teardowns = bindings.map((b) => keyboardRegistry.register(b));
    return () => {
      for (const t of teardowns) t();
      uninstall();
    };
  }, [ctx, selectRange, setVoice, toggleNoteInput, selectElement, clearSelection, undo, redo, setAccidental]);

  return useMemo(() => ({ enterMidiNotes, moveMidiCursor }), [enterMidiNotes, moveMidiCursor]);
}
