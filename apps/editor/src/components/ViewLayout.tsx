/**
 * ViewLayout — shared layout shell for all activity views.
 *
 * The canvas spans the workspace edge-to-edge under dockable panels.
 *
 * Panel widths persist to localStorage and are resizable via thin
 * edge drag handles. The right panel's collapsed state can be driven
 * declaratively (via `rightPanel.collapsed`) or imperatively through
 * the legacy PanelImperativeHandle ref for the "auto-collapse when
 * nothing is selected" pattern.
 */

import { useCallback, useEffect, useRef, useState, type CSSProperties, type ReactNode, type RefObject } from "react";

const MAIN_AREA_BARE_STYLE: CSSProperties = { position: "absolute", inset: 0, zIndex: 0 };
import type { PanelImperativeHandle } from "react-resizable-panels";
import { Panel, Tabs, WorkspaceShell, type PanelSide, type TabDef, type WorkspaceInsets } from "@viritura/ui";
import { useStoredWidth } from "../hooks/useStoredWidth";
import { usePanelToggleRequest } from "../keyboard/panelToggle";
import { useWorkspaceDock } from "../store/workspaceDockStore";

// ═══════════════════════════════════════════
// Types
// ═══════════════════════════════════════════

interface LeftPanelConfig {
  label?: string;
  tabs?: TabDef[];
  activeTab?: string;
  onTabChange?: (id: string) => void;
  content: ReactNode;
  /** Default panel width in pixels. @default 280 */
  defaultSize?: number;
  /** Minimum panel width. @default 200 */
  minSize?: number;
  /** Maximum panel width. @default 500 */
  maxSize?: number;
}

interface RightPanelConfig {
  content: ReactNode;
  /** Default panel width in pixels. @default 320 */
  defaultSize?: number;
  /** Minimum panel width. @default 220 */
  minSize?: number;
  /** Maximum panel width. @default 520 */
  maxSize?: number;
  panelRef?: RefObject<PanelImperativeHandle | null>;
  collapsed?: boolean;
}

/**
 * Insets the floating panels carve out of the workspace, in CSS pixels.
 * Children rendered via a render-function receive these so they can bias
 * their initial scroll (e.g. ScoreCanvas's `safeArea` prop) — the canvas
 * itself still spans the full viewport edge-to-edge.
 */
interface ViewLayoutProps {
  /** Unique ID for persisting panel sizes across sessions. */
  layoutId: string;
  leftPanel?: LeftPanelConfig;
  /**
   * Main content. When a function, the canvas container spans edge-to-edge
   * (full-bleed) and the function receives the panel insets so children
   * can bias their initial layout/scroll to clear floating panels.
   * When a ReactNode in floating mode, the content is rendered full-bleed
   * with zero-inset (no bias applied).
   */
  children: ReactNode | ((insets: WorkspaceInsets) => ReactNode);
  rightPanel?: RightPanelConfig;
  statusBar?: ReactNode;
  transportBar?: ReactNode;
  /**
   * When true, the left panel is docked (not floating) and the main
   * content area is rendered as its own bordered panel card to the
   * right of it. Used by Review mode where the diff viewer needs a
   * hard left boundary instead of bleeding under a floating panel.
   */
  dockedLeft?: boolean;
}

// ═══════════════════════════════════════════
// Floating-panel infrastructure
// ═══════════════════════════════════════════

function useStoredCollapsed(key: string): [boolean, (c: boolean) => void] {
  const [collapsed, setRaw] = useState<boolean>(() => {
    if (typeof window === "undefined") return false;
    return window.localStorage.getItem(key) === "1";
  });
  const setCollapsed = useCallback(
    (c: boolean) => {
      setRaw(c);
      try {
        window.localStorage.setItem(key, c ? "1" : "0");
      } catch {
        /* ignore */
      }
    },
    [key],
  );
  return [collapsed, setCollapsed];
}

// ═══════════════════════════════════════════
// Component
// ═══════════════════════════════════════════

function useBridgedCollapsed(
  externalRef: RefObject<PanelImperativeHandle | null> | undefined,
  collapsed: boolean,
  setCollapsed: (c: boolean) => void,
  declarative: boolean | undefined,
) {
  const collapsedRef = useRef(collapsed);
  // eslint-disable-next-line react-hooks/refs -- intentional ref-bag pattern; refs hold stable identity, not render-time state
  collapsedRef.current = collapsed;
  useEffect(() => {
    if (!externalRef) return;
    externalRef.current = {
      collapse: () => setCollapsed(true),
      expand: () => setCollapsed(false),
      isCollapsed: () => collapsedRef.current,
    } as PanelImperativeHandle;
    return () => {
      if (externalRef) externalRef.current = null;
    };
  }, [externalRef, setCollapsed]);

  useEffect(() => {
    if (declarative === undefined) return;
    setCollapsed(declarative);
  }, [declarative, setCollapsed]);
}

function MainContentArea({
  docked,
  insets,
  children,
}: {
  docked: boolean;
  insets: WorkspaceInsets;
  children: ViewLayoutProps["children"];
}) {
  const content = typeof children === "function" ? children({ ...insets, top: 12 }) : children;
  if (docked) {
    // The docked main area is itself a panel card (not a canvas underlay)
    // — use Panel with explicit positioning + content children. We have
    // to override `width: "auto"` (Panel inlines the numeric `width` prop
    // on its root) so the panel sizes from left+right insets instead of
    // collapsing to 0px.
    const dockedMainStyle: CSSProperties = {
      position: "absolute",
      top: 14,
      bottom: insets.bottom + 14,
      left: insets.left + 10,
      right: insets.right + 10,
      width: "auto",
      overflow: "hidden",
    };
    return (
      <Panel side="left" width={0} zIndex={1} style={dockedMainStyle}>
        {content}
      </Panel>
    );
  }
  return (
    <div
      style={
        typeof children === "function"
          ? MAIN_AREA_BARE_STYLE
          : { ...MAIN_AREA_BARE_STYLE, right: insets.right, bottom: insets.bottom }
      }
    >
      {content}
    </div>
  );
}

function LeftPanelArea({
  leftPanel,
  side,
  width,
  onResize,
  onCollapse,
  shellStyle,
}: {
  leftPanel: LeftPanelConfig;
  side: PanelSide;
  dockLabel?: string;
  width: number;
  onResize: (w: number) => void;
  onCollapse: () => void;
  shellStyle?: CSSProperties;
}) {
  return (
    <Panel
      side={side}
      width={width}
      onResize={onResize}
      min={leftPanel.minSize ?? 200}
      max={leftPanel.maxSize ?? 500}
      onCollapse={onCollapse}
      shellStyle={shellStyle}
    >
      {leftPanel.tabs && leftPanel.activeTab ? (
        <Tabs tabs={leftPanel.tabs} activeTab={leftPanel.activeTab} onTabChange={leftPanel.onTabChange}>
          {leftPanel.content}
        </Tabs>
      ) : (
        leftPanel.content
      )}
    </Panel>
  );
}

function RightPanelArea({
  rightPanel,
  side,
  width,
  onResize,
  onCollapse,
  shellStyle,
}: {
  rightPanel: RightPanelConfig;
  side: PanelSide;
  dockLabel?: string;
  width: number;
  onResize: (w: number) => void;
  onCollapse: () => void;
  shellStyle?: CSSProperties;
}) {
  return (
    <Panel
      side={side}
      width={width}
      onResize={onResize}
      onCollapse={onCollapse}
      min={rightPanel.minSize ?? 220}
      max={rightPanel.maxSize ?? 520}
      shellStyle={shellStyle}
    >
      {rightPanel.content}
    </Panel>
  );
}

export function ViewLayout({
  layoutId,
  leftPanel,
  children,
  rightPanel,
  statusBar,
  transportBar,
  dockedLeft = false,
}: ViewLayoutProps) {
  const [leftW, setLeftW] = useStoredWidth(
    `viritura.${layoutId}.leftW`,
    leftPanel?.defaultSize ?? 280,
    leftPanel?.minSize ?? 200,
    leftPanel?.maxSize ?? 500,
  );
  const [rightW, setRightW] = useStoredWidth(
    `viritura.${layoutId}.rightW`,
    rightPanel?.defaultSize ?? 320,
    rightPanel?.minSize ?? 220,
    rightPanel?.maxSize ?? 520,
  );
  const [leftCollapsed, setLeftCollapsed] = useStoredCollapsed(`viritura.${layoutId}.leftW:collapsed`);
  const [rightCollapsed, setRightCollapsed] = useStoredCollapsed(`viritura.${layoutId}.rightW:collapsed`);

  useBridgedCollapsed(rightPanel?.panelRef, rightCollapsed, setRightCollapsed, rightPanel?.collapsed);
  usePanelToggleRequest(true, () => {
    const anyExpanded = Boolean((leftPanel && !leftCollapsed) || (rightPanel && !rightCollapsed));
    if (anyExpanded) {
      if (leftPanel) setLeftCollapsed(true);
      if (rightPanel) setRightCollapsed(true);
      return;
    }
    if (leftPanel) setLeftCollapsed(false);
    else if (rightPanel) setRightCollapsed(false);
  });

  const { docking, statusVisible, workspaceRef } = useWorkspaceDock(statusBar !== undefined);
  const leftId = `${layoutId}-left`;
  const rightId = `${layoutId}-right`;
  const panelRecovery = [
    ...(leftPanel && leftCollapsed
      ? [{ id: leftId, side: "left" as const, label: "Show panels", onExpand: () => setLeftCollapsed(false) }]
      : []),
    ...(rightPanel && rightCollapsed
      ? [{ id: rightId, side: "right" as const, label: "Show right panel", onExpand: () => setRightCollapsed(false) }]
      : []),
  ];

  return (
    <div style={containerStyle}>
      <WorkspaceShell
        ref={workspaceRef}
        statusBar={statusBar}
        transportBar={transportBar}
        statusVisible={statusVisible}
        docking={docking}
        panelRecovery={panelRecovery}
        canvas={(shellInsets) => (
          <MainContentArea docked={dockedLeft} insets={shellInsets}>
            {children}
          </MainContentArea>
        )}
      >
        {leftPanel && !leftCollapsed && (
          <LeftPanelArea
            key={leftId}
            dockLabel={leftPanel?.label}
            leftPanel={leftPanel}
            side="left"
            width={leftW}
            onResize={setLeftW}
            onCollapse={() => setLeftCollapsed(true)}
          />
        )}

        {rightPanel && !rightCollapsed && (
          <RightPanelArea
            key={rightId}
            rightPanel={rightPanel}
            side="right"
            width={rightW}
            onResize={setRightW}
            onCollapse={() => setRightCollapsed(true)}
          />
        )}
      </WorkspaceShell>
    </div>
  );
}

// ═══════════════════════════════════════════
// Styles
// ═══════════════════════════════════════════

const containerStyle: CSSProperties = {
  display: "flex",
  flexDirection: "column",
  height: "100%",
  overflow: "hidden",
};

// Canvas occupies the remaining viewport — see render block above for the
// inline panel-aware insets that keep its center inside the visible region.
