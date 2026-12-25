/**
 * Panel — the single docked side-panel primitive used by every workspace
 * activity (Write, Engrave, Play, Review, Perform, Publish).
 *
 * Positioning: when rendered as a direct child of <WorkspaceShell>, the
 * shell scans Panel children, groups them by `side`, and injects the
 * computed `left` / `right` style so panels stack automatically without
 * any per-callsite offset math. When rendered standalone, the panel
 * falls back to `position: relative; height: 100%` and the caller is
 * responsible for placement.
 *
 * Header / body / footer: pass `title`/`subtitle`/`actions`/`onClose` to
 * render the standard header strip. Body content is `children`. Optional
 * `footer` slot. Set `scrollBody` to wrap children in an overflow:auto
 * column container — the canonical recipe for scrollable side panels.
 * Custom panel layouts use `PanelScrollArea` and `PanelFooter`; every
 * band reserves balanced scrollbar gutters so content edges align
 * without per-panel padding fixes.
 *
 * Resizing: pass `width` + `onResize` + `min`/`max`. The panel renders
 * an internal edge-drag handle on the inboard edge (`side="left"`
 * panels get a right-edge handle; `side="right"` panels get a left-edge
 * handle). WorkspaceShell supplies independent height sizing on the top
 * edge of bottom-docked panels. Drop `onResize` for a fixed-size panel.
 *
 * Visual reference: was `WorkspacePanel` in
 * apps/editor/src/components/WorkspacePanel.tsx.
 */
import {
  useCallback,
  useContext,
  useRef,
  useState,
  type CSSProperties,
  type HTMLAttributes,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
  type Ref,
} from "react";
import styles from "./Panel.module.css";
import { PanelHeader } from "../PanelHeader/PanelHeader";
import { BottomPanelLayout, PanelDockControls, PanelDockResize, useBottomPanelLayout } from "./dockControls";

const COLLAPSE_DRAG_THRESHOLD = 32;

export type PanelSide = "left" | "right" | "bottom";

export interface PanelProps {
  /** Which edge of the workspace this panel docks to. Read by WorkspaceShell. */
  side: PanelSide;
  /** Accessible name of the workspace dock control. */
  dockLabel?: string;
  /** Panel width in pixels. */
  width: number;
  /** Initial height when bottom-docked, clamped to the available workspace. */
  defaultBottomHeight?: number;
  /** Resize callback. When provided, an edge drag handle is rendered. */
  onResize?: (width: number) => void;
  /** Minimum width when resizing. Defaults to 200. */
  min?: number;
  /** Maximum width when resizing. Defaults to 500. */
  max?: number;
  /** Collapses the panel when its resize handle is dragged past the minimum size. */
  onCollapse?: () => void;

  /** Header title text. Triggers header render when set. */
  title?: ReactNode;
  /** Optional second-line description / status. */
  subtitle?: ReactNode;
  /** Optional small icon shown left of the title. */
  icon?: ReactNode;
  /** Optional right-aligned action buttons in the header. */
  actions?: ReactNode;
  /** Close handler — when set, renders a ✕ button on the header right. */
  onClose?: () => void;
  /** Override the default ✕ glyph. */
  closeIcon?: ReactNode;

  /** Optional footer content. */
  footer?: ReactNode;
  /** When true, wrap children in an overflow:auto column body. */
  scrollBody?: boolean;

  /** Stack order. Default 2. */
  zIndex?: number;
  /** Extra class names appended after the base panel class. */
  className?: string;
  /** Inline style overrides — merged last (after shell-injected positioning). */
  style?: CSSProperties;

  /**
   * Positioning style injected by <WorkspaceShell>. Do not set manually
   * when rendering inside a shell — the shell computes this from the
   * panel's `side`, `width`, and sibling widths.
   */
  shellStyle?: CSSProperties;

  children?: ReactNode;
}

export interface PanelFooterProps {
  /** Footer content, typically a full-width panel action. */
  children: ReactNode;
  /** Extra class names appended after the standard footer class. */
  className?: string;
}

function joinClasses(...names: (string | undefined)[]): string {
  return names.filter(Boolean).join(" ");
}

/** Standard non-scrolling footer surface for panels and tab-local panel content. */
export function PanelFooter({ children, className }: PanelFooterProps) {
  return <div className={joinClasses(styles.footer, styles.gutter, className)}>{children}</div>;
}

export interface PanelScrollAreaProps extends HTMLAttributes<HTMLDivElement> {
  ref?: Ref<HTMLDivElement>;
}

/**
 * Scrollable panel body. Reserves balanced scrollbar gutters so its
 * content shares one horizontal grid with `PanelFooter`,
 * `PanelSearchHeader`, and the panel header. Rows own their inline
 * padding so hover backgrounds can still run edge to edge.
 */
export function PanelScrollArea({ className, ...props }: PanelScrollAreaProps) {
  return <div {...props} className={joinClasses(styles.scrollArea, "viritura-scroll", className)} />;
}

/** Groups independent sections into up to two columns in a wide bottom panel. */
export function PanelColumns({ className, ...props }: HTMLAttributes<HTMLDivElement>) {
  const bottomLayout = useBottomPanelLayout();
  return <div {...props} className={joinClasses(bottomLayout ? styles.columns : undefined, className)} />;
}

export function Panel({
  side,
  width,
  onResize,
  min = 200,
  max = 500,
  onCollapse,
  title,
  subtitle,
  icon,
  actions,
  onClose,
  closeIcon,
  footer,
  scrollBody = false,
  zIndex = 2,
  className,
  style,
  shellStyle,
  children,
}: PanelProps) {
  const dockControls = useContext(PanelDockControls);
  const dockResize = useContext(PanelDockResize);
  const [dragSize, setDragSize] = useState<number | null>(null);
  const [collapsePending, setCollapsePending] = useState(false);
  const hasHeader = title !== undefined || onClose !== undefined;
  const bodyClass = scrollBody
    ? joinClasses(styles.body, styles.scrollArea, styles.bodyScroll, "viritura-scroll")
    : styles.body;
  const bottomResize = dockResize ? dockResize.bottom : undefined;
  const rootStyle: CSSProperties = {
    width: side === "bottom" ? width : (dragSize ?? width),
    zIndex,
    ...shellStyle,
    ...(bottomResize && dragSize !== null ? { top: "auto", height: dragSize } : {}),
    ...style,
  };
  const resize =
    dockResize === false || onResize === undefined
      ? undefined
      : side === "bottom"
        ? bottomResize
        : { size: width, min, max, onResize };
  const handleSide = side === "bottom" ? "top" : side === "left" ? "right" : "left";
  return (
    <div
      className={joinClasses(styles.panel, className)}
      style={rootStyle}
      data-collapse-pending={collapsePending ? "" : undefined}
    >
      <div className={styles.chrome}>
        {dockControls}
        {hasHeader && (
          <PanelHeader
            className={joinClasses(styles.header, styles.gutter)}
            title={title}
            subtitle={subtitle}
            icon={icon}
            actions={actions}
            onClose={onClose}
            closeIcon={closeIcon}
          />
        )}
        <PanelDockControls.Provider value={null}>
          <PanelDockResize.Provider value={null}>
            <BottomPanelLayout.Provider value={Boolean(bottomResize)}>
              {hasHeader || footer !== undefined || scrollBody ? <div className={bodyClass}>{children}</div> : children}
            </BottomPanelLayout.Provider>
          </PanelDockResize.Provider>
        </PanelDockControls.Provider>
        {footer !== undefined && <PanelFooter>{footer}</PanelFooter>}
      </div>
      {resize && (
        <ResizeHandle
          side={handleSide}
          size={resize.size}
          onDrag={resize.onResize}
          onDragPreview={setDragSize}
          onCollapsePending={setCollapsePending}
          onCollapse={dockResize ? dockResize.onCollapse : onCollapse}
          min={resize.min}
          max={resize.max}
        />
      )}
    </div>
  );
}

interface ResizeHandleProps {
  side: "left" | "right" | "top";
  size: number;
  onDrag: (size: number) => void;
  onDragPreview: (size: number | null) => void;
  onCollapsePending: (pending: boolean) => void;
  onCollapse?: () => void;
  min: number;
  max: number;
}

interface ResizeDrag {
  pointerId: number;
  start: number;
  size: number;
  rawSize: number;
  collapse: boolean;
}

function ResizeHandle({
  side,
  size,
  onDrag,
  onDragPreview,
  onCollapsePending,
  onCollapse,
  min,
  max,
}: ResizeHandleProps) {
  const dragRef = useRef<ResizeDrag | null>(null);

  const onPointerDown = useCallback(
    (e: ReactPointerEvent<HTMLDivElement>) => {
      if (e.button !== 0 || dragRef.current) return;
      e.preventDefault();
      e.currentTarget.setPointerCapture(e.pointerId);
      dragRef.current = {
        pointerId: e.pointerId,
        start: side === "top" ? e.clientY : e.clientX,
        size,
        rawSize: size,
        collapse: false,
      };
    },
    [side, size],
  );

  const onPointerMove = useCallback(
    (e: ReactPointerEvent<HTMLDivElement>) => {
      const s = dragRef.current;
      if (s?.pointerId !== e.pointerId) return;
      const delta = (side === "top" ? e.clientY : e.clientX) - s.start;
      const next = side === "right" ? s.size + delta : s.size - delta;
      s.rawSize = next;
      // Past the threshold the panel signals it will hide, but collapses only on release so the drag can back out.
      const collapse = onCollapse !== undefined && next <= Math.max(0, min - COLLAPSE_DRAG_THRESHOLD);
      if (collapse !== s.collapse) onCollapsePending(collapse);
      s.collapse = collapse;
      onDragPreview(Math.max(0, min - COLLAPSE_DRAG_THRESHOLD, Math.min(max, next)));
      if (next >= min) onDrag(Math.min(max, next));
    },
    [side, onDrag, onDragPreview, onCollapsePending, onCollapse, min, max],
  );

  const onPointerUp = useCallback(
    (e: ReactPointerEvent<HTMLDivElement>) => {
      const drag = dragRef.current;
      if (drag?.pointerId !== e.pointerId) return;
      dragRef.current = null;
      if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId);
      onDragPreview(null);
      if (drag.collapse) {
        onCollapsePending(false);
        onCollapse?.();
      } else if (drag.rawSize < min) {
        onDrag(min);
      }
    },
    [min, onDrag, onDragPreview, onCollapsePending, onCollapse],
  );

  const onPointerCancel = useCallback(
    (e: ReactPointerEvent<HTMLDivElement>) => {
      if (dragRef.current?.pointerId !== e.pointerId) return;
      dragRef.current = null;
      onDragPreview(null);
      onCollapsePending(false);
    },
    [onDragPreview, onCollapsePending],
  );

  return (
    <div
      className={styles.resize}
      data-side={side}
      data-panel-resize
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerCancel}
      onLostPointerCapture={onPointerCancel}
    />
  );
}
