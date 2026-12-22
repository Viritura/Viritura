import {
  cloneElement,
  isValidElement,
  type ComponentProps,
  type CSSProperties,
  type ReactNode,
  type RefObject,
} from "react";
import { Panel } from "@viritura/ui";
import { ToolbarPortal } from "../components/AppShell";
import { withSelectionFixItem } from "../components/selectionContextMenuItems";
import { FixReviewDialog, IssuesCount, IssuesPanel, IssuesStatus, useIssuesWorkspace } from "../scorelint";
import type { WorkspaceMode } from "./workspaceMode";
import { AppBanners } from "./AppBanners";
import { AppWorkspace } from "./AppWorkspace";
import { AppOverlays } from "./AppOverlays";

const APP_ROOT_STYLE: CSSProperties = {
  fontFamily: "system-ui, sans-serif",
  display: "flex",
  flexDirection: "column",
  flex: 1,
  minHeight: 0,
  position: "relative",
  overflow: "hidden",
  background: "var(--bg)",
  color: "var(--text)",
};

/** Adds an item to the left slot of the mode's Write or Preview status bar. */
function withStatusItem(statusBar: ReactNode, item: ReactNode): ReactNode {
  return isValidElement<{ left?: ReactNode }>(statusBar) ? cloneElement(statusBar, { left: item }) : statusBar;
}

type AppBannersProps = ComponentProps<typeof AppBanners>;
type AppWorkspaceProps = Omit<ComponentProps<typeof AppWorkspace>, "keyboardActive">;
type AppOverlaysProps = ComponentProps<typeof AppOverlays>;

export interface AppInnerViewProps {
  isActiveView: boolean | undefined;
  /** The active workspace mode (Write / Engrave / Publish). */
  mode: WorkspaceMode;
  dropRef: RefObject<HTMLDivElement | null>;
  handleDragOver: (e: React.DragEvent) => void;
  handleDragLeave: (e: React.DragEvent) => void;
  handleDrop: (e: React.DragEvent) => Promise<void> | void;
  banners: AppBannersProps;
  workspace: AppWorkspaceProps;
  overlays: AppOverlaysProps;
}

/**
 * Pure render shell for AppInner. Receives the active `WorkspaceMode` plus the
 * banners / workspace / overlays prop bags and lays them out. The mode supplies
 * its own toolbar; this shell never branches on which mode is active.
 */
export function AppInnerView({
  isActiveView,
  mode,
  dropRef,
  handleDragOver,
  handleDragLeave,
  handleDrop,
  banners,
  workspace,
  overlays,
}: AppInnerViewProps) {
  const issuesAvailable = mode.kind === "write" || mode.kind === "engrave";
  const issues = useIssuesWorkspace(issuesAvailable, workspace.canvasRef);
  return (
    <div
      ref={dropRef}
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
      style={APP_ROOT_STYLE}
    >
      {/* View toolbar — the active mode supplies its own content (MenuBar is
          global via AppShell). Only the active view paints into the portal. */}
      {isActiveView && mode.toolbar && <ToolbarPortal>{mode.toolbar}</ToolbarPortal>}

      <AppBanners {...banners} />
      <AppWorkspace
        {...workspace}
        keyboardActive={isActiveView ?? true}
        mode={
          issuesAvailable
            ? {
                ...mode,
                onTogglePanels: () => issues.togglePanels(mode),
                statusBar: withStatusItem(
                  mode.statusBar,
                  <IssuesStatus
                    issues={issues.issues}
                    checked={issues.state.kind === "report"}
                    open={issues.open}
                    onToggle={() => issues.setOpen(!issues.open)}
                  />,
                ),
                canvasProps: {
                  ...mode.canvasProps,
                  scorelintMarkers: issues.markers,
                  onScorelintMarkerSelect: issues.selectMarker,
                  onScorelintMarkerFix: issues.fixMarker,
                  buildSelectionMenuItems: mode.canvasProps.buildSelectionMenuItems
                    ? (context) =>
                        withSelectionFixItem(
                          mode.canvasProps.buildSelectionMenuItems?.(context) ?? [],
                          issues.selectionFixCommand(),
                        )
                    : undefined,
                },
                panels: issues.open
                  ? [
                      ...mode.panels,
                      <Panel
                        key="scorelint-issues"
                        dockLabel="Issues panel"
                        side="right"
                        width={issues.panel.width}
                        onResize={issues.panel.setWidth}
                        min={280}
                        max={640}
                        defaultBottomHeight={360}
                        title="Issues"
                        actions={
                          issues.state.kind === "report" && (
                            <IssuesCount issues={issues.issues} severities={issues.severities} />
                          )
                        }
                      >
                        <IssuesPanel
                          key={issues.documentGeneration}
                          state={issues.state}
                          score={issues.score}
                          issues={issues.issues}
                          severities={issues.severities}
                          onSeveritiesChange={issues.setSeverities}
                          highlight={issues.highlight}
                          onHighlightChange={issues.setHighlight}
                          focus={issues.focus}
                          onReveal={issues.reveal}
                          onPreviewFixes={issues.fixes.preview}
                          config={issues.config}
                          selectionFixes={issues.selectionFixes}
                        />
                      </Panel>,
                    ]
                  : mode.panels,
              }
            : mode
        }
      />
      {issuesAvailable && (
        <FixReviewDialog
          review={issues.fixes.review}
          stale={issues.fixes.stale}
          onAccept={issues.fixes.accept}
          onReject={issues.fixes.reject}
        />
      )}
      <AppOverlays {...overlays} />
    </div>
  );
}
