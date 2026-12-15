/**
 * buildWriteMode — assembles the Write-mode `WorkspaceMode` (chrome + canvas
 * props). Write has no dedicated state hook (its state lives in AppInner), so
 * this builder takes the relevant slice of that state and produces the same
 * `WorkspaceMode` shape the Engrave/Publish builders do, making Write a peer
 * mode rather than "the absence of the others".
 *
 * Write's left panel is Palettes + History only. The roster, layout tree, and
 * score list moved to Setup mode, so none of those callbacks are threaded here
 * any more.
 */
import type { ReactNode, RefObject } from "react";
import { Panel, WriteStatusBar, type WriteViewMode as ViewMode, type MenuItemDef } from "@viritura/ui";
import { TransportBar } from "@viritura/playback";
import { ConnectedChordTrackSettings } from "../components/ChordTrack";
import { useViewStateStore } from "../store/viewStateStore";
import { Toolbar } from "../components/Toolbar";
import { WorkspaceToolbar } from "../components/WorkspaceToolbar";
import { ScoreSwitcher } from "../scoreSwitcher";
import { ProjectFileSwitcher } from "../projectFiles";
import { ReaderViewPopover, readerViewMode, setReaderResponsive, type ReaderViewSettings } from "../readerView";
import { FullscreenButton } from "../fullscreen";
import { LeftPanel, type WriteLeftTab } from "../components/LeftPanel";
import { NotationInspector } from "../components/NotationInspector";
import { MnxSourcePanel } from "../components/MnxSourcePanel";
import type { ScoreCanvasHandle, SelectionMenuContext } from "../components/ScoreCanvas";
import { formatZoomPercent } from "../zoomScale";
import { MIN_ZOOM, MAX_ZOOM } from "../viewport";
import { closeDialog, openDialog } from "../store/dialogStore";
import type { WorkspaceMode } from "./workspaceMode";
import type { useFloatingPanel } from "./useFloatingPanel";
import type { useSelection } from "../store/selectionStore";

type FloatingPanel = ReturnType<typeof useFloatingPanel>;
type SelectionState = ReturnType<typeof useSelection>;

export interface BuildWriteModeArgs {
  canvasRef: RefObject<ScoreCanvasHandle | null>;
  onTogglePanels: () => void;
  leftFloat: FloatingPanel;
  sourceFloat: FloatingPanel;
  chordSettingsOpen: boolean;
  chordSettingsWidth: number;
  selectedScoreIndex: number;
  handleSelectScore: (index: number) => void;
  /** Path keys of condensed staves currently expanded on the canvas. */
  expandedCondensingStaves: Set<string>;
  handleExpandCondensingStave: (pathKey: string) => void;
  /** Builds the canvas right-click editing commands; called each time the menu opens. */
  buildSelectionMenuItems: (context: SelectionMenuContext) => readonly MenuItemDef[];
  selectedPartIds: string[];
  viewMode: ViewMode;
  setViewMode: (m: ViewMode) => void;
  /** Per-device reader overrides applied to the Write canvas. */
  readerView: ReaderViewSettings;
  currentZoom: number;
  useWritten: boolean;
  handleConcertPitchToggle: (written: boolean) => void;
  beatCountIssueCount: number;
  onRepairMeasures: () => void;
  onDismissBeatCountWarnings: () => void;

  inspectorFocus: NonNullable<React.ComponentProps<typeof NotationInspector>>["preferredSection"];
  selection: SelectionState;
  dialogs: { source?: boolean };
  writeLeftTab: WriteLeftTab;
  setWriteLeftTab: (tab: WriteLeftTab) => void;
  paletteSectionRequest: { id: string; requestId: number } | null;
}

export function buildWriteMode(args: BuildWriteModeArgs): WorkspaceMode {
  const { leftFloat, sourceFloat, selection, inspectorFocus, dialogs } = args;

  const panels: ReactNode[] = [];
  if (!leftFloat.collapsed) {
    panels.push(
      <Panel
        key="write-left"
        dockLabel="Write panel"
        side="left"
        width={leftFloat.width}
        onResize={leftFloat.setWidth}
        min={200}
        max={500}
        onCollapse={() => leftFloat.setCollapsed(true)}
      >
        <LeftPanel
          preferredInspectorSection={selection.kind === "single" ? inspectorFocus : null}
          activeTab={args.writeLeftTab}
          onActiveTabChange={args.setWriteLeftTab}
          paletteSectionRequest={args.paletteSectionRequest}
          horizonTextFrames={args.viewMode === "horizon"}
          getCurrentPageIndex={() => args.canvasRef.current?.getCurrentPageIndex() ?? 0}
        />
      </Panel>,
    );
  }
  if (dialogs.source) {
    panels.push(
      <Panel
        key="write-source"
        dockLabel="MNX Source panel"
        side="right"
        width={sourceFloat.width}
        onResize={sourceFloat.setWidth}
        min={280}
        max={700}
      >
        <MnxSourcePanel onClose={() => closeDialog("source")} />
      </Panel>,
    );
  }
  if (args.chordSettingsOpen && args.viewMode === "horizon") {
    panels.push(
      <Panel
        key="chord-settings"
        dockLabel="Chord Settings panel"
        side="right"
        title="Chord settings"
        width={args.chordSettingsWidth}
        min={280}
        max={500}
        scrollBody
        onResize={(width) => useViewStateStore.getState().setChordSettingsWidth(width)}
        onClose={() => useViewStateStore.getState().setChordSettingsOpen(false)}
        onCollapse={() => useViewStateStore.getState().setChordSettingsOpen(false)}
      >
        <ConnectedChordTrackSettings />
      </Panel>,
    );
  }
  return {
    kind: "write",
    leftPanelCollapsed: leftFloat.collapsed,
    onExpandLeftPanel: () => leftFloat.setCollapsed(false),
    onTogglePanels: args.onTogglePanels,
    canvasProps: {
      interactionMode: "write",
      showHiddenItems: true,
      showChordTrack: true,
      selectedPartIds: args.selectedPartIds,
      onToggleCondensedStaff: args.handleExpandCondensingStave,
      buildSelectionMenuItems: args.buildSelectionMenuItems,
      readerView: args.readerView,
      ...(args.readerView.responsive ? { viewMode: readerViewMode(args.readerView) } : {}),
    },
    panels,
    toolbar: (
      <WorkspaceToolbar
        left={
          <>
            <ProjectFileSwitcher />
            <ScoreSwitcher selectedScoreIndex={args.selectedScoreIndex} onSelectScore={args.handleSelectScore} />
          </>
        }
        center={<Toolbar />}
        right={<TransportBar />}
      />
    ),
    statusBar: (
      <WriteStatusBar
        zoom={args.currentZoom}
        zoomLabel={formatZoomPercent(args.currentZoom)}
        minZoom={MIN_ZOOM}
        maxZoom={MAX_ZOOM}
        onZoomChange={(z) => args.canvasRef.current?.setZoom(z)}
        onResetZoom={() => args.canvasRef.current?.resetViewport()}
        onZoomToFit={() => args.canvasRef.current?.fitPage()}
        onCalibrate={() => openDialog("calibration")}
        beatCountIssueCount={args.beatCountIssueCount}
        onRepairMeasures={args.onRepairMeasures}
        onDismissBeatCountWarnings={args.onDismissBeatCountWarnings}
        viewMode={args.viewMode}
        onViewModeChange={(m) => args.setViewMode(m)}
        responsive={args.readerView.responsive}
        onResponsiveChange={setReaderResponsive}
        viewSettings={<ReaderViewPopover scoreIndex={args.selectedScoreIndex} />}
        fullscreenControl={<FullscreenButton />}
        useWritten={args.useWritten}
        onConcertPitchToggle={args.handleConcertPitchToggle}
      />
    ),
  };
}
