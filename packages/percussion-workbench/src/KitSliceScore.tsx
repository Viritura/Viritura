import type { CSSProperties, ReactNode } from "react";
import { ScoreView } from "@viritura/score-viewer-react";
import { SLICE_SPATIUM } from "./drumKitSlice";
import styles from "./DrumKitStaff.module.css";

/** Don't paint a page fill — the music blends into the surrounding surface. */
const PAGE_STYLE: CSSProperties = { boxShadow: "none", background: "transparent" };

/** Engine-engraved kit slice on a bare, transparent page; `style` positions the cropped page. */
export function KitSliceScore({
  mnx,
  pageWidth,
  style,
  assetBaseUrl,
  children,
}: {
  readonly mnx: string | object;
  readonly pageWidth: number;
  readonly style: CSSProperties;
  readonly assetBaseUrl?: string;
  readonly children: ReactNode;
}) {
  const scoreStyle: CSSProperties = { width: pageWidth, height: pageWidth * (297 / 210), ...style };

  return (
    <ScoreView
      mnx={mnx}
      assetBaseUrl={assetBaseUrl}
      pageWidth={pageWidth}
      spatium={SLICE_SPATIUM}
      viewMode="page"
      className={styles.score}
      style={scoreStyle}
      pageBackground="transparent"
      bare
      pageStyle={PAGE_STYLE}
      loadingFallback={<div className={styles.loading}>Loading staff…</div>}
    >
      {children}
    </ScoreView>
  );
}
