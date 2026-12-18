import { useRef, useMemo, type CSSProperties } from "react";
import type { KitComponentEdit } from "./types";
import { buildKitSliceMnx, slicePageWidth } from "./drumKitSlice";
import { useKitSliceContent, useKitSliceCrop, useObservedContentBox, type KitSliceBoundsHandler } from "./kitSliceCrop";
import { KitSliceScore } from "./KitSliceScore";
import styles from "./DrumKitStaff.module.css";

export interface KitMappingPreviewProps {
  readonly rows: readonly KitComponentEdit[];
}

/** Cap zoom-to-fit so a small kit (few drums) doesn't enlarge unreasonably. */
const MAX_FIT_SCALE = 1.8;

/** Fixed height (px) of the preview box. The engraved kit slice is scaled to
 *  fit *within* this box (both axes), so the whole staff — including stems and
 *  notes above the lines — always shows without clipping or scrolling. */
const PREVIEW_BOX_HEIGHT = 132;

/** Fixed-height preview box; content is scaled to fit within it (both axes). */
const PREVIEW_WRAP_STYLE: CSSProperties = { height: PREVIEW_BOX_HEIGHT };

/**
 * Read-only percussion mapping preview. Renders the same engine-engraved kit
 * slice as {@link DrumKitStaff} (clef + staff + each notehead at its position
 * and shape) but with no interaction overlay — used to show a part's drum-kit
 * mapping inline (e.g. the Musicians ▸ Instruments roster) where editing is
 * deferred to the full Drum Kit dialog.
 */
export function KitMappingPreview({ rows }: KitMappingPreviewProps) {
  const sliceMnx = useMemo(() => buildKitSliceMnx(rows), [rows]);
  const pageWidth = useMemo(() => slicePageWidth(rows.length), [rows.length]);
  const { crop, onContentBounds } = useKitSliceCrop();
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const box = useObservedContentBox(wrapRef);

  // Zoom-to-fit within the box: scale by the smaller of the width/height ratios
  // (so the full staff fits both ways, capped so a tiny kit doesn't balloon),
  // then translate the cropped origin and center in the leftover space. A
  // single transform (origin top-left) over the page the engine laid out at its
  // natural margins.
  const scoreStyle = useMemo<CSSProperties>(() => {
    if (!crop || box.width <= 0 || box.height <= 0 || crop.width <= 0 || crop.height <= 0) {
      return { marginTop: 0, marginLeft: 0 };
    }
    const scale = Math.min(MAX_FIT_SCALE, box.width / crop.width, box.height / crop.height);
    const tx = Math.max(0, (box.width - crop.width * scale) / 2) - crop.left * scale;
    const ty = Math.max(0, (box.height - crop.height * scale) / 2) - crop.top * scale;
    return { transform: `translate(${tx}px, ${ty}px) scale(${scale})`, transformOrigin: "top left" };
  }, [crop, box]);

  return (
    <div ref={wrapRef} className={styles.previewWrap} style={PREVIEW_WRAP_STYLE}>
      <KitSliceScore mnx={sliceMnx} pageWidth={pageWidth} style={scoreStyle}>
        <StaffBoundsReporter mnx={sliceMnx} pageWidth={pageWidth} onContentBounds={onContentBounds} />
      </KitSliceScore>
    </div>
  );
}

interface BoundsProps {
  readonly mnx: string | object;
  readonly pageWidth: number;
  readonly onContentBounds: KitSliceBoundsHandler;
}

/** Read-only sibling that measures the engraved music's content extent so the
 *  host can crop away the engine's page margins (same bounds reporting as
 *  `DrumKitStaff`'s overlay, minus all pointer interaction). */
function StaffBoundsReporter({ mnx, pageWidth, onContentBounds }: BoundsProps) {
  useKitSliceContent(mnx, pageWidth, onContentBounds);
  return null;
}
