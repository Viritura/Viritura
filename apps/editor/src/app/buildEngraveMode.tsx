/**
 * buildEngraveMode — assembles the Engrave-mode `WorkspaceMode` (chrome +
 * canvas props) from the `useEngraveMode` data bag plus the shared chrome
 * dependencies. Pure view assembly; all state/effects live in the hook.
 */
import type { ReactNode, RefObject } from "react";
import { Button, Panel, PreviewStatusBar, type PreviewViewMode, type WriteViewMode as ViewMode } from "@viritura/ui";
import { TransportBar } from "@viritura/playback";
import { Eye } from "lucide-react";
import { ScoreSwitcher } from "../scoreSwitcher";
import { ProjectFileSwitcher } from "../projectFiles";
import { EngraveLeftPanel } from "../components/modes/engrave/EngraveLeftPanel";
import { BreakToolbar } from "../components/modes/engrave/BreakToolbar";
import { WorkspaceToolbar, WorkspaceToolbarGroup } from "../components/WorkspaceToolbar";
import type { ScoreCanvasHandle } from "../components/ScoreCanvas";
import { formatZoomPercent } from "../zoomScale";
import { MIN_ZOOM, MAX_ZOOM } from "../viewport";
import { openDialog } from "../store/dialogStore";
import type { EngraveMode } from "./useEngraveMode";
import type { WorkspaceMode } from "./workspaceMode";
import type { useFloatingPanel } from "./useFloatingPanel";

type FloatingPanel = ReturnType<typeof useFloatingPanel>;

export interface BuildEngraveModeArgs {
  engrave: EngraveMode;
  onTogglePanels: () => void;
  leftFloat: FloatingPanel;
  canvasRef: RefObject<ScoreCanvasHandle | null>;
  currentZoom: number;
  /** Clamped (non-horizon) preview view mode. */
  previewViewMode: PreviewViewMode;
  setViewMode: (m: ViewMode) => void;
  useWritten: boolean;
  handleConcertPitchToggle: (written: boolean) => void;
  /** Path keys of condensed staves currently expanded on the canvas. */
  expandedCondensingStaves: Set<string>;
  handleExpandCondensingStave: (pathKey: string) => void;
}

export function buildEngraveMode(args: BuildEngraveModeArgs): WorkspaceMode {
  const { engrave, canvasRef, currentZoom, previewViewMode, setViewMode } = args;

  // Selecting a score also drops any expanded-system state, which was tied to
  // the score being engraved when the left rail owned this control.
  const handleSelectScore = (index: number) => {
    engrave.setActiveScoreIndex(index);
    engrave.setExpandedSystem(null);
  };

  const panels: ReactNode[] = [];
  if (!args.leftFloat.collapsed) {
    panels.push(
      <Panel
        key="engrave-house-style"
        dockLabel="House Style panel"
        side="left"
        width={args.leftFloat.width}
        onResize={args.leftFloat.setWidth}
        min={280}
        max={480}
        onCollapse={() => args.leftFloat.setCollapsed(true)}
      >
        <EngraveLeftPanel
          score={engrave.score}
          activeScoreIndex={engrave.activeScoreIndex}
          onInstrumentNameDisplayChange={engrave.handleInstrumentNameDisplayChange}
          onAutoHideEmptyPartsChange={engrave.handleAutoHideEmptyPartsChange}
          selectedBreakKind={engrave.selectedBreakKind}
          selectedAfterMeasureNumber={engrave.selectedBreakAfterMeasureNumber}
          hasLayoutOverrides={engrave.hasLayoutOverrides}
          onRemoveSelectedBreak={engrave.handleRemoveSelectedBreak}
          onResetAll={engrave.handleResetAll}
          slur={{
            id: engrave.slurId,
            shape: engrave.slurShape,
            onChange: engrave.onSlurChange,
            onReset: engrave.onSlurReset,
            onDeselect: engrave.onSlurDeselect,
          }}
        />
      </Panel>,
    );
  }

  return {
    kind: "engrave",
    canvasProps: {
      interactionMode: "engrave",
      selectedPartIds: undefined,
      onToggleCondensedStaff: args.handleExpandCondensingStave,
      engraveAdornments: engrave.engraveAdornments,
      selectedEngraveMarkerId: engrave.selectedMarkerId,
      onEngraveBarlineClick: engrave.onBarlineClick,
      onEngraveMarkerClick: engrave.onMarkerClick,
      onEngraveEmptyClick: engrave.onEmptyClick,
      onEngraveStaffEyeClick: engrave.onStaffEyeClick,
      onEngraveSlurShapeEdit: engrave.onSlurShapeEdit,
      onEngraveSlurShapeReset: engrave.onSlurShapeReset,
      onEngraveSlurReanchor: engrave.onSlurReanchor,
      onEngraveSlurSelectionChange: engrave.onSlurSelectionChange,
      onEngraveTextExpressionOffsetEdit: engrave.onTextExpressionOffsetEdit,
    },
    panels,
    leftPanelCollapsed: args.leftFloat.collapsed,
    leftPanelId: "engrave-house-style",
    onExpandLeftPanel: () => args.leftFloat.setCollapsed(false),
    onTogglePanels: args.onTogglePanels,
    toolbar: (
      <WorkspaceToolbar
        left={
          <>
            <ProjectFileSwitcher />
            <ScoreSwitcher selectedScoreIndex={engrave.activeScoreIndex} onSelectScore={handleSelectScore} />
          </>
        }
        center={
          <WorkspaceToolbarGroup label="Engrave layout">
            <BreakToolbar
              selected={engrave.selectedMarkerId !== null}
              kind={engrave.selectedBreakKind}
              onSetKind={engrave.handleSetSelectedBreak}
            />
            {engrave.hasAnyHidden && (
              <Button
                variant="default"
                size="sm"
                shape="icon"
                onClick={engrave.handleShowAllHidden}
                tooltip="Restore visibility of all hidden staves on every system"
                ariaLabel="Show all hidden staves"
              >
                <Eye size={14} />
              </Button>
            )}
          </WorkspaceToolbarGroup>
        }
        right={<TransportBar />}
      />
    ),
    statusBar: (
      <PreviewStatusBar
        zoom={currentZoom}
        zoomLabel={formatZoomPercent(currentZoom)}
        minZoom={MIN_ZOOM}
        maxZoom={MAX_ZOOM}
        onZoomChange={(z) => canvasRef.current?.setZoom(z)}
        onResetZoom={() => canvasRef.current?.resetViewport()}
        onCalibrate={() => openDialog("calibration")}
        viewMode={previewViewMode}
        onViewModeChange={(m) => setViewMode(m)}
        useWritten={args.useWritten}
        onConcertPitchToggle={args.handleConcertPitchToggle}
        testId="engrave-preview-statusbar"
      />
    ),
  };
}
