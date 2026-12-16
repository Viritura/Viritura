import {
  Children,
  cloneElement,
  isValidElement,
  useCallback,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
  type Ref,
} from "react";
import { Panel, type PanelProps, type PanelSide } from "../Panel/Panel";
import { DockControl } from "./DockControl";
import { DockablePanel } from "./DockablePanel";
import { BOTTOM_DROP_ZONE, type DockDrop } from "./dockDrop";
import { dockSteps, reorderDockItems, WORKSPACE_STATUS_ID, type DockOrders, type DockTarget } from "./dockOrder";
import {
  bottomPanelSize,
  getCanvasInsets,
  layoutPanels,
  WORKSPACE_STATUS_ZONE_HEIGHT,
  STATUS_RAIL_WIDTH,
  type WorkspaceInsets,
} from "./dockLayout";
import styles from "./WorkspaceShell.module.css";
import { StatusDock } from "./statusDock";
import { playDockMotion, snapshotDock, type DockSnapshot } from "./dockMotion";

export interface WorkspaceDocking {
  panelSides: Readonly<Partial<Record<string, PanelSide>>>;
  statusSide: PanelSide;
  orders?: DockOrders;
  onMove: (id: string, side: PanelSide, order: readonly string[]) => void;
  allowPopout: boolean;
}

interface PanelRecovery {
  id: string;
  side: PanelSide;
  label: string;
  onExpand: () => void;
}

export interface WorkspaceShellProps {
  ref?: Ref<HTMLDivElement>;
  /**
   * Render prop for the underlay (typically a score canvas). Receives
   * the running insets reflecting open panels so the canvas can keep
   * its safe area in sync.
   */
  canvas?: (insets: WorkspaceInsets) => ReactNode;
  /** Status bar contents. Rendered on the bottom edge unless moved. */
  statusBar?: ReactNode;
  /** When true, the status zone is pinned visible (otherwise hover-only). */
  statusVisible?: boolean;
  /** Enables drag and menu-based docking. Panel children must have stable keys. */
  docking?: WorkspaceDocking;
  /** Temporarily hides panels without discarding their state or reserving canvas space. */
  panelsHidden?: boolean;
  /** Edge buttons for panels collapsed by the consumer rather than by the shell. */
  panelRecovery?: readonly PanelRecovery[];
  /** Extra class names appended to the shell root. */
  className?: string;
  style?: CSSProperties;
  /** <Panel> children + any auxiliary overlays. */
  children?: ReactNode;
}

export function WorkspaceShell({
  ref,
  canvas,
  statusBar,
  statusVisible = false,
  docking,
  panelsHidden = false,
  panelRecovery = [],
  className,
  style,
  children,
}: WorkspaceShellProps): React.ReactElement {
  const [preview, setPreview] = useState<DockDrop | null>(null);
  const [workspaceHeight, setWorkspaceHeight] = useState(0);
  const [bottomHeights, setBottomHeights] = useState<ReadonlyMap<string, number>>(() => new Map());
  const [collapsed, setCollapsed] = useState<ReadonlySet<string>>(() => new Set());
  const shellRef = useRef<HTMLDivElement | null>(null);
  const motion = useRef<DockSnapshot | null>(null);
  const attachShell = useCallback(
    (node: HTMLDivElement | null) => {
      shellRef.current = node;
      if (typeof ref === "function") return ref(node);
      if (ref) ref.current = node;
      return undefined;
    },
    [ref],
  );
  const [popped, setPopped] = useState<ReadonlySet<string>>(() => new Set());
  const onPoppedOut = useCallback((id: string, out: boolean) => {
    setPopped((current) => {
      if (current.has(id) === out) return current;
      const next = new Set(current);
      if (out) next.add(id);
      else next.delete(id);
      return next;
    });
  }, []);
  const { panels, others } = splitChildren(children);
  const statusSide = statusBar !== undefined ? (docking?.statusSide ?? "bottom") : undefined;
  const entries = panels.map((panel, index) => {
    const id = String(panel.key ?? index);
    const side = docking?.panelSides[id] ?? panel.props.side;
    const verticalSize = side === "bottom" ? bottomPanelSize(bottomHeights.get(id), workspaceHeight, statusSide) : null;
    return { id, panel, side, width: panel.props.width, height: verticalSize?.size, verticalSize };
  });
  const hasBottomPanels = entries.some(({ side }) => side === "bottom");
  useLayoutEffect(() => {
    const shell = shellRef.current;
    if (!shell || !hasBottomPanels) return;
    const measure = () => setWorkspaceHeight(shell.clientHeight);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(shell);
    return () => observer.disconnect();
  }, [hasBottomPanels]);
  const docked = entries.filter(({ id }) => !popped.has(id) && !collapsed.has(id));
  const layout = layoutPanels(panelsHidden ? [] : docked, statusSide, docking?.orders);
  const recovery = new Map<PanelSide, PanelRecovery[]>();
  const addRecovery = (item: PanelRecovery) => {
    const side = docking?.panelSides[item.id] ?? item.side;
    const items = recovery.get(side) ?? [];
    items.push(item);
    recovery.set(side, items);
  };
  for (const item of panelRecovery) addRecovery(item);
  for (const { id, panel, side } of entries) {
    if (!collapsed.has(id)) continue;
    addRecovery({
      id,
      side,
      label: `Show ${panel.props.dockLabel ?? "panel"}`,
      onExpand: () => setCollapsed((current) => new Set([...current].filter((key) => key !== id))),
    });
  }
  const canvasInsets = getCanvasInsets(layout, panelsHidden, statusVisible, new Set(recovery.keys()));
  const dockKey = JSON.stringify([layout.orders, statusSide]);
  useLayoutEffect(() => {
    const pending = motion.current;
    motion.current = null;
    if (pending && shellRef.current) playDockMotion(shellRef.current, pending);
  }, [dockKey]);
  const move = (id: string, target: DockTarget) => {
    if (shellRef.current) motion.current = snapshotDock(shellRef.current);
    docking?.onMove(
      id,
      target.side,
      reorderDockItems(layout.orders[target.side], id, target, layout.statusInsideBottom),
    );
  };

  const rootClass = className ? `${styles.shell} ${className}` : styles.shell;
  const statusClass = statusVisible ? `${styles.statusZone} ${styles.statusZoneVisible}` : styles.statusZone;
  const shellStyle = {
    ...style,
    "--workspace-status-zone-height": `${statusSide === "bottom" ? WORKSPACE_STATUS_ZONE_HEIGHT : 0}px`,
    "--workspace-status-rail-width": `${STATUS_RAIL_WIDTH}px`,
  } as CSSProperties;

  return (
    <div ref={attachShell} className={rootClass} style={shellStyle} data-workspace-shell>
      {canvas !== undefined && <div className={styles.canvasLayer}>{canvas(canvasInsets)}</div>}
      <div hidden={panelsHidden}>
        {entries.map(({ id, panel, side, verticalSize }) => {
          const frame = layout.frames.get(id) ?? {};
          return docking ? (
            <DockablePanel
              key={id}
              id={id}
              panel={panel}
              side={side}
              frameStyle={frame}
              collapsed={collapsed.has(id)}
              resize={{
                onCollapse: panel.props.onCollapse ?? (() => setCollapsed((current) => new Set(current).add(id))),
                bottom: verticalSize
                  ? {
                      ...verticalSize,
                      onResize: (height) => setBottomHeights((current) => new Map(current).set(id, height)),
                    }
                  : undefined,
              }}
              steps={dockSteps(side, layout.orders[side], id)}
              onMove={move}
              onPreview={setPreview}
              allowPopout={docking.allowPopout}
              onPoppedOut={onPoppedOut}
            />
          ) : (
            cloneElement(panel, { key: id, shellStyle: frame })
          );
        })}
      </div>
      {others}
      {!panelsHidden &&
        Array.from(recovery, ([side, items]) => (
          <div key={side} className={styles.panelRecovery} data-side={side} style={{ [side]: layout.insets[side] }}>
            {items.map(({ id, label, onExpand }) => (
              <button key={id} type="button" className={styles.panelHandle} onClick={onExpand} aria-label={label} />
            ))}
          </div>
        ))}
      {statusSide && (
        <div
          className={statusClass}
          style={layout.statusStyle}
          data-workspace-status-zone
          data-dock-item={WORKSPACE_STATUS_ID}
          data-side={statusSide}
        >
          {docking ? (
            <div className={styles.statusContent}>
              <DockControl
                id={WORKSPACE_STATUS_ID}
                label="status bar"
                side={statusSide}
                steps={dockSteps(statusSide, layout.orders[statusSide], WORKSPACE_STATUS_ID)}
                onMove={(target) => move(WORKSPACE_STATUS_ID, target)}
                onPreview={setPreview}
              />
              <StatusDock.Provider value={statusSide}>{statusBar}</StatusDock.Provider>
            </div>
          ) : (
            statusBar
          )}
        </div>
      )}
      {preview && (
        <div
          className={styles.dropPreview}
          data-side={preview.target.side}
          data-insertion={preview.marker ? "" : undefined}
          style={preview.marker}
          aria-hidden
        />
      )}
    </div>
  );
}

interface SplitChildren {
  panels: ReadonlyArray<React.ReactElement<PanelProps>>;
  others: ReactNode[];
}

/**
 * A child counts as a "Panel" if it is the Panel primitive itself OR a
 * thin wrapper component whose root renders <Panel>. We detect wrappers
 * structurally: they must expose a dock `side` and a
 * numeric `width` in their props. The shell injects `shellStyle` via
 * cloneElement; wrappers are expected to spread it onto their inner
 * Panel (see PublishView's LeftLayoutsPanel / RightExportPanel). This
 * keeps consumers free to extract their own per-feature wrappers
 * without losing positioning. Without this, the wrapper falls into
 * `others`, renders without shellStyle, and the inner Panel inherits
 * the default `position: relative` — no margins, no stacking.
 */
function isPanelLike(child: React.ReactElement<unknown>): child is React.ReactElement<PanelProps> {
  if (child.type === Panel) return true;
  const props = child.props as Partial<PanelProps> | null | undefined;
  if (!props) return false;
  return (
    (props.side === "left" || props.side === "right" || props.side === "bottom") && typeof props.width === "number"
  );
}

function splitChildren(children: ReactNode): SplitChildren {
  const panels: React.ReactElement<PanelProps>[] = [];
  const others: ReactNode[] = [];
  Children.forEach(children, (child) => {
    if (isValidElement(child) && isPanelLike(child)) {
      panels.push(child);
    } else if (child !== null && child !== undefined && child !== false && child !== true) {
      others.push(child);
    }
  });
  return { panels, others };
}
