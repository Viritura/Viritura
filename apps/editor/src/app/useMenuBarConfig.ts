import { useMemo } from "react";
import type { MenuBarCallbacks, MenuBarState } from "../components/MenuBar";
import type { SelectionState } from "../store/selectionStore";
import { openDialog, toggleDialog } from "../store/dialogStore";
import { openStartCenter, setStartCenterOpen } from "../store/onboardingStore";
import type { RecentScore } from "../store/recentScores";
import { useViewStateStore } from "../store/viewStateStore";

const WEBSITE_BASE_URL =
  (import.meta.env.VITE_VIRITURA_WEBSITE_URL as string | undefined)?.replace(/\/+$/, "") ??
  (import.meta.env.DEV ? "http://localhost:5180" : "https://viritura.com");
const DOCS_URL = `${WEBSITE_BASE_URL}/docs`;

export interface MenuBarConfigDeps {
  hasDocument: boolean;
  canUndo: boolean;
  canRedo: boolean;
  selection: SelectionState;
  canTranspose: boolean;
  instrumentChange?: MenuBarState["instrumentChange"];
  handleSwitchBarInstrument?: (partIndex: number) => void;
  handleRemoveBarInstrumentChange?: () => void;
  canSetHarpPedals?: boolean;
  canDistribute: boolean;
  canSwapStaffContents: boolean;
  recentScores: readonly RecentScore[];
  handleOpenFile: () => void | Promise<void>;
  handleImportFile: () => void | Promise<void>;
  handleOpenProject: () => void | Promise<void>;
  handleSelectRecent: (entry: RecentScore) => void | Promise<void>;
  handleSave: () => void | Promise<void>;
  handleSaveAs: () => void | Promise<void>;
  undo: () => void;
  redo: () => void;
  handleCopy: () => void | Promise<void>;
  handleCut: () => void | Promise<void>;
  handlePaste: () => void | Promise<void>;
  handlePasteMerge: () => void | Promise<void>;
  handleExplodeSelection: () => void | Promise<void>;
  handleReduceSelection: () => void | Promise<void>;
  handleSelectChordTopNote: () => void;
  handleSelectChordBottomNote: () => void;
  handleDeleteSelection: () => void;
  handleDeleteSelectedBars: () => void;
  handleSwapStaffContents: () => void;
  handleSelectAll: () => void;
  handleZoomIn: () => void;
  handleZoomOut: () => void;
  handleResetZoom: () => void;
  canUseChordTrack?: boolean;
  handleSetTimeSignature: NonNullable<MenuBarCallbacks["onSetTimeSignature"]>;
  handleSetKeySignature: NonNullable<MenuBarCallbacks["onSetKeySignature"]>;
  handleSetRepeatStart: NonNullable<MenuBarCallbacks["onSetRepeatStart"]>;
  handleSetBarline: NonNullable<MenuBarCallbacks["onSetBarline"]>;
  handleSetRepeatEnd: NonNullable<MenuBarCallbacks["onSetRepeatEnd"]>;
  handleSetClef: NonNullable<MenuBarCallbacks["onSetClef"]>;
  handleSetEnding: NonNullable<MenuBarCallbacks["onSetEnding"]>;
  handleExportPdf: () => void | Promise<void>;
  handleExportSvg: () => void | Promise<void>;
  onOpenPublish: (() => void) | undefined;
  onOpenPageSetup: (() => void) | undefined;
}

export interface MenuBarConfig {
  menuCallbacks: MenuBarCallbacks;
  menuState: MenuBarState;
  recentMenuEntries: { id: string; label: string; sublabel?: string }[];
}

function useRecentMenuEntries(recentScores: readonly RecentScore[]): MenuBarConfig["recentMenuEntries"] {
  return useMemo(
    () =>
      [...recentScores]
        .sort((a, b) => b.lastOpened - a.lastOpened)
        .map((entry) =>
          entry.vcs
            ? { id: entry.id, label: entry.vcs.rootName, sublabel: entry.vcs.scoreRelPath }
            : { id: entry.id, label: entry.scoreName },
        ),
    [recentScores],
  );
}

/** Callbacks for the Edit and context menus' "Switch instrument" submenu. */
function useInstrumentChangeCallbacks({
  handleSwitchBarInstrument,
  handleRemoveBarInstrumentChange,
}: Pick<MenuBarConfigDeps, "handleSwitchBarInstrument" | "handleRemoveBarInstrumentChange">) {
  return useMemo(
    () => ({
      onSwitchBarInstrument: handleSwitchBarInstrument,
      onAddBarInstrument: () => openDialog("barInstrumentAdd"),
      onAddBarTuning: () => openDialog("barTuningAdd"),
      onRemoveBarInstrumentChange: handleRemoveBarInstrumentChange,
    }),
    [handleSwitchBarInstrument, handleRemoveBarInstrumentChange],
  );
}

/**
 * Build the merged MenuBar callbacks/state/recents config. The caller is
 * responsible for registering them via `useRegisterMenuCallbacks`/`State`/
 * `RecentEntries` (which need an `isActiveView` flag to scope per workspace).
 */
export function useMenuBarConfig(deps: MenuBarConfigDeps): MenuBarConfig {
  const {
    hasDocument,
    canUndo,
    canRedo,
    selection,
    canTranspose,
    instrumentChange,
    canSetHarpPedals,
    canDistribute,
    recentScores,
    handleOpenFile,
    handleImportFile,
    handleOpenProject,
    handleSelectRecent,
    handleSave,
    handleSaveAs,
    undo,
    redo,
    handleCopy,
    handleCut,
    handlePaste,
    handlePasteMerge,
    handleExplodeSelection,
    handleReduceSelection,
    handleSelectChordTopNote,
    handleSelectChordBottomNote,
    handleDeleteSelection,
    handleDeleteSelectedBars,
    handleSwapStaffContents,
    handleSelectAll,
    handleZoomIn,
    handleZoomOut,
    handleResetZoom,
    canUseChordTrack,
    handleSetTimeSignature,
    handleSetKeySignature,
    handleSetRepeatStart,
    handleSetBarline,
    handleSetRepeatEnd,
    handleSetClef,
    handleSetEnding,
    handleExportPdf,
    handleExportSvg,
    onOpenPublish,
    onOpenPageSetup,
  } = deps;
  const chordTrackEnabled = useViewStateStore((state) => state.chordTrackEnabled);
  const instrumentChangeCallbacks = useInstrumentChangeCallbacks(deps);

  const menuCallbacks: MenuBarCallbacks = useMemo(
    () => ({
      ...instrumentChangeCallbacks,
      onNewScore: () => openStartCenter("newProject"),
      onOpenFile: () => {
        void handleOpenFile();
      },
      onOpenProject: () => {
        void handleOpenProject();
      },
      onImport: () => {
        void handleImportFile();
      },
      onShowStartCenter: () => setStartCenterOpen(true),
      onSelectRecentEntry: (id) => {
        const entry = recentScores.find((e) => e.id === id);
        if (entry) void handleSelectRecent(entry);
      },
      onSave: () => {
        void handleSave();
      },
      onSaveAs: () => {
        void handleSaveAs();
      },
      onUndo: () => undo(),
      onRedo: () => redo(),
      onCopy: () => {
        void handleCopy();
      },
      onCut: () => {
        void handleCut();
      },
      onPaste: () => {
        void handlePaste();
      },
      onPasteMerge: () => {
        void handlePasteMerge();
      },
      onExplodeSelection: handleExplodeSelection,
      onReduceSelection: handleReduceSelection,
      onSelectChordTopNote: handleSelectChordTopNote,
      onSelectChordBottomNote: handleSelectChordBottomNote,
      onDelete: handleDeleteSelection,
      onDeleteSelectedBars: handleDeleteSelectedBars,
      onSwapStaffContents: handleSwapStaffContents,
      onSelectAll: handleSelectAll,
      onZoomIn: handleZoomIn,
      onZoomOut: handleZoomOut,
      onResetZoom: handleResetZoom,
      onToggleChordTrack: () => {
        const state = useViewStateStore.getState();
        state.setChordTrackEnabled(!state.chordTrackEnabled);
      },
      onTranspose: () => openDialog("transpose"),
      onSetHarpPedals: () => openDialog("harpPedals"),
      onSplitOrchestralStaves: () => openDialog("orchestralStaffSplit"),
      onSetTimeSignature: handleSetTimeSignature,
      onSetKeySignature: handleSetKeySignature,
      onSetRepeatStart: handleSetRepeatStart,
      onSetBarline: handleSetBarline,
      onSetRepeatEnd: handleSetRepeatEnd,
      onSetClef: handleSetClef,
      onSetEnding: handleSetEnding,
      onShowHelp: () => openDialog("help"),
      onOpenDocs: () => {
        window.open(DOCS_URL, "_blank", "noopener,noreferrer");
      },
      onToggleSource: () => toggleDialog("source"),
      onPageSetup: () => onOpenPageSetup?.(),
      onExportPdf: () => {
        void handleExportPdf();
      },
      onExportSvg: () => {
        void handleExportSvg();
      },
      onShare: () => openDialog("gistShare"),
      onOpenPublish: () => {
        onOpenPublish?.();
      },
    }),
    [
      handleOpenFile,
      handleImportFile,
      handleOpenProject,
      handleSelectRecent,
      recentScores,
      handleSave,
      handleSaveAs,
      undo,
      redo,
      handleCopy,
      handleCut,
      handlePaste,
      handlePasteMerge,
      handleExplodeSelection,
      handleReduceSelection,
      handleSelectChordTopNote,
      handleSelectChordBottomNote,
      handleDeleteSelection,
      handleDeleteSelectedBars,
      handleSwapStaffContents,
      handleSelectAll,
      handleZoomIn,
      handleZoomOut,
      handleResetZoom,
      handleSetTimeSignature,
      handleSetKeySignature,
      handleSetRepeatStart,
      handleSetBarline,
      handleSetRepeatEnd,
      handleSetClef,
      handleSetEnding,
      handleExportPdf,
      handleExportSvg,
      onOpenPublish,
      onOpenPageSetup,
      instrumentChangeCallbacks,
    ],
  );

  const menuState: MenuBarState = useMemo(
    () => ({
      hasDocument,
      canUndo,
      canRedo,
      hasSelection: selection.kind !== "none",
      canDeleteSelectedBars: selection.kind === "measure",
      canTranspose,
      instrumentChange,
      canSetHarpPedals,
      canDistribute,
      canSwapStaffContents: deps.canSwapStaffContents,
      canUseChordTrack,
      chordTrackEnabled,
    }),
    [
      hasDocument,
      canUndo,
      canRedo,
      selection,
      canTranspose,
      instrumentChange,
      canSetHarpPedals,
      canDistribute,
      deps.canSwapStaffContents,
      canUseChordTrack,
      chordTrackEnabled,
    ],
  );

  const recentMenuEntries = useRecentMenuEntries(recentScores);

  return { menuCallbacks, menuState, recentMenuEntries };
}
