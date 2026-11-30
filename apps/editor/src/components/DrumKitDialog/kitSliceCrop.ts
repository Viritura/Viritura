import { useCallback, useEffect, useMemo, useState, type RefObject } from "react";
import { useScoreView } from "@viritura/score-viewer-react";
import { detectStaves, SpatialIndex, getElementType, type ElementBBox } from "@viritura/renderer";
import { drumKitPreviewLayout } from "./drumKitPreviewLayout";

/** Vertical padding (display-list px) kept around the music when cropping. */
const CROP_PAD = 8;

/** Crop rectangle (display-list px) around the engraved kit slice. */
export interface KitSliceCrop {
  readonly top: number;
  readonly height: number;
  readonly left: number;
  readonly width: number;
}

/** Reports the music's content extent: vertical (top, bottom) and the staff's left/right edges. */
export type KitSliceBoundsHandler = (top: number, bottom: number, left: number, right: number) => void;

/**
 * Crops the engine's full-page layout down to the kit slice's music. The engine lays out a
 * page whose margins dwarf a one-line kit staff, so the host feeds `onContentBounds` from
 * {@link useKitSliceContent} and positions the page by the resulting padded `crop`.
 */
export function useKitSliceCrop(): { crop: KitSliceCrop | null; onContentBounds: KitSliceBoundsHandler } {
  const [crop, setCrop] = useState<KitSliceCrop | null>(null);
  const onContentBounds = useCallback<KitSliceBoundsHandler>((top, bottom, left, right) => {
    const cropTop = Math.max(0, top - CROP_PAD);
    const cropLeft = Math.max(0, left - CROP_PAD);
    setCrop({ top: cropTop, height: bottom + CROP_PAD - cropTop, left: cropLeft, width: right + CROP_PAD - cropLeft });
  }, []);
  return { crop, onContentBounds };
}

/** Content-box size of `ref`'s element, tracked with a ResizeObserver. */
export function useObservedContentBox(ref: RefObject<HTMLElement | null>): { width: number; height: number } {
  const [box, setBox] = useState({ width: 0, height: 0 });
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver((entries) => {
      const cr = entries[0]?.contentRect;
      if (cr) setBox({ width: cr.width, height: cr.height });
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [ref]);
  return box;
}

/**
 * Engine geometry for the kit slice rendered by the enclosing `ScoreView`: the detected staff,
 * a spatial index of the display list, and event bounding boxes sorted left to right. Reports
 * the music's content bounds so the host can crop the page margins (an explicit pageWidth
 * gives the slice a large fixed margin we don't want).
 */
export function useKitSliceContent(mnx: string | object, pageWidth: number, onContentBounds: KitSliceBoundsHandler) {
  const { displayList } = useScoreView();
  const preview = useMemo(
    () => (displayList ? drumKitPreviewLayout(mnx, pageWidth) : null),
    [displayList, mnx, pageWidth],
  );
  const staff = useMemo(() => (preview ? detectStaves(preview)[0] : undefined), [preview]);
  const index = useMemo(() => (preview ? SpatialIndex.fromDisplayList(preview) : null), [preview]);
  const eventBoxes = useMemo<ElementBBox[]>(
    () => (index ? index.all.filter((e) => getElementType(e.id) === "event").sort((a, b) => a.x - b.x) : []),
    [index],
  );

  useEffect(() => {
    if (!staff) return;
    let top = staff.y;
    let bottom = staff.y + staff.height;
    let right = staff.xEnd;
    for (const b of eventBoxes) {
      top = Math.min(top, b.y);
      bottom = Math.max(bottom, b.y + b.height);
      right = Math.max(right, b.x + b.width);
    }
    onContentBounds(top, bottom, staff.x, right);
  }, [staff, eventBoxes, onContentBounds]);

  return { staff, index, eventBoxes };
}
