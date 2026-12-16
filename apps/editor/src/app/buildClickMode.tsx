import type { RefObject } from "react";
import { LazyActivity, LazyClickView } from "./lazyActivities";
import type { ScoreCanvasHandle } from "../components/ScoreCanvas";
import type { ReaderViewSettings } from "../readerView";
import type { ClickCanvasConfig } from "../store/clickCanvasStore";
import type { WorkspaceMode } from "./workspaceMode";
import { ClickDockBar } from "./ClickDockBar";

interface BuildClickModeArgs {
  readonly canvasRef: RefObject<ScoreCanvasHandle | null>;
  readonly config: ClickCanvasConfig;
  readonly mnx: string;
  readonly canvasZoom?: number;
  readonly onTogglePanels: () => void;
  readonly readerView: ReaderViewSettings;
  readonly hasClickStatus?: boolean;
  readonly hasClickTransport?: boolean;
}

export function buildClickMode({
  canvasRef,
  config,
  mnx,
  canvasZoom,
  onTogglePanels,
  readerView,
  hasClickStatus,
  hasClickTransport,
}: BuildClickModeArgs): WorkspaceMode {
  return {
    kind: "click",
    leftPanelCollapsed: true,
    onExpandLeftPanel: onTogglePanels,
    onTogglePanels,
    canvasProps: {
      interactionMode: "click",
      selectedScoreIndex: config.selectedScoreIndex,
      selectedPartIds: config.selectedPartIds,
      sourcePartIndex: config.sourcePartIndex,
      onClickMeasure: config.onSelectMeasure,
      viewMode: config.viewMode,
      pageSetupOverride: config.pageSetup,
      fitToView: config.fitToView,
      fitRequest: config.fitRequest,
      useWrittenOverride: config.useWritten,
      readerView,
      // Reading uses the full canvas; the panel recovery handle and transport are overlays.
      layoutSafeArea: { left: 12, top: 12, right: 12, bottom: 12 },
    },
    panels: [],
    statusBar: hasClickStatus ? <ClickDockBar bar="status" /> : undefined,
    transportBar: hasClickTransport ? <ClickDockBar bar="transport" /> : undefined,
    keepTransportInFocus: true,
    siblings: (
      <LazyActivity label="Click">
        <LazyClickView mnx={mnx} canvasRef={canvasRef} canvasZoom={canvasZoom} docked />
      </LazyActivity>
    ),
  };
}
