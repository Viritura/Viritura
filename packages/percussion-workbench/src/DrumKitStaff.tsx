import {
  useRef,
  useMemo,
  useCallback,
  useEffect,
  type CSSProperties,
  type PointerEvent as ReactPointerEvent,
} from "react";
import { useScoreView } from "@viritura/score-viewer-react";
import { paintSelectionOverlay, type ElementBBox } from "@viritura/renderer";
import type { KitComponentEdit } from "./types";
import { buildKitSliceMnx, orderedSliceComponents, slicePageWidth } from "./drumKitSlice";
import { staffPositionFromDlY } from "./drumKitStaffInteraction";
import { useKitSliceContent, useKitSliceCrop, type KitSliceBoundsHandler } from "./kitSliceCrop";
import { KitSliceScore } from "./KitSliceScore";
import styles from "./DrumKitStaff.module.css";

export interface DrumKitStaffProps {
  readonly assetBaseUrl?: string;
  readonly rows: readonly KitComponentEdit[];
  readonly selectedId: string | null;
  /** Add a new component at the clicked staff position. */
  readonly onAdd: (staffPosition: number) => void;
  /** Select a component (click without drag). */
  readonly onSelect: (id: string) => void;
}

/** Movement (px) beyond which a pointer gesture is no longer a click. */
const CLICK_MOVEMENT_THRESHOLD = 3;
/**
 * Interactive percussion staff. The staff, clef and noteheads are rendered by
 * the real engraving engine from a preview MNX slice; a transparent overlay
 * maps clicks to add / select using the engine's own
 * geometry (detected staff lines + element bounding boxes).
 *
 * The engine lays out a full page whose margins dwarf a one-line kit staff, so
 * the overlay reports the music's content bounds and a separate crop window
 * hides the page margins without shrinking the viewer's own viewport.
 */
export function DrumKitStaff({ rows, selectedId, onAdd, onSelect, assetBaseUrl }: DrumKitStaffProps) {
  const sliceMnx = useMemo(() => buildKitSliceMnx(rows), [rows]);
  const orderedIds = useMemo(() => orderedSliceComponents(rows).map((c) => c.id), [rows]);
  const pageWidth = useMemo(() => slicePageWidth(rows.length), [rows.length]);
  const { crop, onContentBounds } = useKitSliceCrop();

  const cropStyle = useMemo<CSSProperties>(
    () => ({ width: crop?.width ?? "100%", height: crop?.height ?? 72 }),
    [crop],
  );
  const scoreStyle = useMemo<CSSProperties>(
    () => ({ position: "absolute", top: -(crop?.top ?? 0), left: -(crop?.left ?? 0) }),
    [crop],
  );

  return (
    <div className={styles.wrap}>
      <div className={styles.crop} style={cropStyle}>
        <KitSliceScore mnx={sliceMnx} pageWidth={pageWidth} style={scoreStyle} assetBaseUrl={assetBaseUrl}>
          <StaffInteractionOverlay
            mnx={sliceMnx}
            pageWidth={pageWidth}
            orderedIds={orderedIds}
            selectedId={selectedId}
            onAdd={onAdd}
            onSelect={onSelect}
            onContentBounds={onContentBounds}
          />
        </KitSliceScore>
      </div>
    </div>
  );
}

interface OverlayProps {
  readonly mnx: string | object;
  readonly pageWidth: number;
  readonly orderedIds: readonly string[];
  readonly selectedId: string | null;
  readonly onAdd: (staffPosition: number) => void;
  readonly onSelect: (id: string) => void;
  /** Report the music's content extent (display-list px) — vertical (top,
   *  bottom) for height crop, and the left/right edges for the horizontal
   *  crop + centering. */
  readonly onContentBounds: KitSliceBoundsHandler;
}

interface PointerGesture {
  id: string | null; // null = potential add on empty staff
  startX: number;
  startY: number;
  moved: boolean;
}

/**
 * Transparent pointer layer over the rendered slice. Uses `detectStaves` for
 * the staff geometry and a `SpatialIndex` of the display list for notehead
 * hit-testing, so no glyph/staff geometry is re-implemented here.
 */
function StaffInteractionOverlay({
  mnx,
  pageWidth,
  orderedIds,
  selectedId,
  onAdd,
  onSelect,
  onContentBounds,
}: OverlayProps) {
  const { zoom, pagePositions } = useScoreView();
  const ref = useRef<HTMLDivElement | null>(null);
  const selCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const gestureRef = useRef<PointerGesture | null>(null);

  const { staff, index, eventBoxes } = useKitSliceContent(mnx, pageWidth, onContentBounds);

  // Map each component id to its EVENT-level bbox by the bbox's last path
  // segment (the slice tags every event with `id = componentId`, so the bbox
  // is `…/{componentId}`). This is robust to layout (no positional x-index),
  // and naturally skips `…/n0` notehead bboxes whose last segment isn't a
  // component id.
  const componentIds = useMemo(() => new Set(orderedIds), [orderedIds]);
  const eventByComponent = useMemo(() => {
    const m = new Map<string, ElementBBox>();
    for (const b of eventBoxes) {
      const seg = b.id.split("/").pop();
      if (seg && componentIds.has(seg)) m.set(seg, b);
    }
    return m;
  }, [eventBoxes, componentIds]);

  const page = pagePositions[0];

  // Paint the selection highlight using the SAME renderer the main score canvas
  // uses (paintSelectionOverlay) — no bespoke highlight geometry. We look up the
  // selected component's notehead-level element id (`{event}/n0`) by id, so it
  // gets the standard notehead ellipse; falling back to the event id.
  useEffect(() => {
    const canvas = selCanvasRef.current;
    if (!canvas || !page || !index) return;
    const dpr = typeof window !== "undefined" ? window.devicePixelRatio || 1 : 1;
    canvas.width = Math.ceil(page.width * dpr);
    canvas.height = Math.ceil(page.height * dpr);
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, page.width, page.height);
    if (!selectedId) return;
    const box = eventByComponent.get(selectedId);
    if (!box) return;
    const noteId = `${box.id}/n0`;
    const targetId = index.getBBox(noteId) ? noteId : box.id;
    // Display-list coords are unzoomed; the page canvas is drawn at `zoom`.
    ctx.scale(zoom, zoom);
    paintSelectionOverlay(ctx, index, new Set([targetId]));
  }, [page, index, selectedId, eventByComponent, zoom]);

  // Convert a pointer event to display-list coordinates (unzoomed).
  const toDl = useCallback(
    (e: ReactPointerEvent): { x: number; y: number } | null => {
      const el = ref.current;
      if (!el || zoom <= 0) return null;
      const rect = el.getBoundingClientRect();
      return { x: (e.clientX - rect.left) / zoom, y: (e.clientY - rect.top) / zoom };
    },
    [zoom],
  );

  // Which component's notehead is under this dl point? Maps by id, not x-index.
  const componentAt = useCallback(
    (dlX: number, dlY: number): string | null => {
      const pad = 6;
      for (const [compId, b] of eventByComponent) {
        if (dlX >= b.x - pad && dlX <= b.x + b.width + pad && dlY >= b.y - pad && dlY <= b.y + b.height + pad) {
          return compId;
        }
      }
      return null;
    },
    [eventByComponent],
  );

  const handlePointerDown = useCallback(
    (e: ReactPointerEvent) => {
      if (e.button !== 0) return;
      const dl = toDl(e);
      if (!dl) return;
      ref.current?.setPointerCapture(e.pointerId);
      const id = componentAt(dl.x, dl.y);
      gestureRef.current = { id, startX: dl.x, startY: dl.y, moved: false };
    },
    [toDl, componentAt],
  );

  const handlePointerMove = useCallback(
    (e: ReactPointerEvent) => {
      const gesture = gestureRef.current;
      if (!gesture || gesture.moved) return;
      const dl = toDl(e);
      if (!dl) return;
      gesture.moved = Math.abs(dl.x - gesture.startX) + Math.abs(dl.y - gesture.startY) >= CLICK_MOVEMENT_THRESHOLD;
    },
    [toDl],
  );

  const handlePointerUp = useCallback(
    (e: ReactPointerEvent) => {
      const gesture = gestureRef.current;
      gestureRef.current = null;
      if (ref.current?.hasPointerCapture(e.pointerId)) ref.current.releasePointerCapture(e.pointerId);
      if (!gesture || gesture.moved || !staff) return;
      const dl = toDl(e);
      if (!dl) return;
      if (gesture.id) {
        onSelect(gesture.id);
      } else {
        // Click on empty staff → add a component at that position.
        onAdd(staffPositionFromDlY(dl.y, staff));
      }
    },
    [toDl, staff, onSelect, onAdd],
  );

  if (!page) return null;

  const overlayStyle: CSSProperties = {
    position: "absolute",
    left: page.x,
    top: page.y,
    width: page.width,
    height: page.height,
  };

  const selCanvasStyle: CSSProperties = {
    position: "absolute",
    left: page.x,
    top: page.y,
    width: page.width,
    height: page.height,
    pointerEvents: "none",
  };

  return (
    <>
      <canvas ref={selCanvasRef} style={selCanvasStyle} aria-hidden />
      <div
        ref={ref}
        className={styles.overlay}
        style={overlayStyle}
        role="application"
        aria-label="Percussion-map staff. Click a notehead to select it, or click empty staff to add one."
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={() => {
          gestureRef.current = null;
        }}
      />
    </>
  );
}
