/**
 * WriteStatusBar: shared Write/Click composition of the StatusBar shell.
 *
 * The status bar is auto-hidden / hover-revealed chrome, so it intentionally
 * carries no persistent informational content (selected note, score title,
 * cursor/hover debug) — those would be unreliable to read at a glance.
 * It holds only the active controls that the user reaches for:
 *
 *   - center: transient beat-count warning + repair/dismiss actions
 *   - right:  concert/written toggle, view-mode select, reader settings, zoom/reset/fit controls
 *
 * Purely presentational: the caller pre-formats the zoom label and supplies
 * primitive props. Display-calibration and editor-specific Score wiring stay
 * in the editor — the ui lib only sees what it needs to render.
 */
import type { ReactNode } from "react";
import { Button } from "../Button/Button";
import { ButtonGroup } from "../ButtonGroup/ButtonGroup";
import { StatusBar as StatusBarShell } from "./StatusBar";
import type { StatusBarProps } from "./StatusBar";
import { StatusSelect } from "./StatusSelect";
import { StatusZoomControls } from "./StatusZoomControls";
import styles from "./WriteStatusBar.module.css";

export type ViewMode = "page" | "spread" | "spread-h" | "horizon" | "reader-page" | "reader-spread" | "reader-scroll";

export interface WriteStatusBarProps extends Pick<StatusBarProps, "className" | "ariaLabel"> {
  /** Current zoom level (1.0 = 100%) */
  zoom: number;
  /** Pre-formatted zoom label, e.g. "100%". Caller owns formatting so the
   *  ui lib doesn't depend on the editor's display-calibration system. */
  zoomLabel: string;
  /** Minimum allowed zoom */
  minZoom: number;
  /** Maximum allowed zoom */
  maxZoom: number;
  /** Called when the user changes the zoom via the slider */
  onZoomChange: (zoom: number) => void;
  /** Called to reset zoom to 100% */
  onResetZoom: () => void;
  /** Fit the current page/spread or Horizon staff height to the viewport. */
  onZoomToFit?: () => void;
  /** Whether automatic view fitting is active. */
  fitActive?: boolean;
  /** Called when user clicks the calibration button next to the zoom slider */
  onCalibrate?: () => void;
  /** Number of measures with beat count issues */
  beatCountIssueCount?: number;
  /** Called when user clicks "Repair" on beat count warning */
  onRepairMeasures?: () => void;
  /** Called when user clicks "Dismiss" on beat count warning */
  onDismissBeatCountWarnings?: () => void;
  /** Current view mode */
  viewMode?: ViewMode | undefined;
  /** Called when user toggles view mode */
  onViewModeChange?: ((mode: Exclude<ViewMode, "reader-page" | "reader-spread" | "reader-scroll">) => void) | undefined;
  /** Whether Responsive mode (pages sized to the window, reader overrides applied) is on. */
  responsive?: boolean;
  /** Called when the user enters or leaves Responsive mode. Omit to exclude it from the view-mode select. */
  onResponsiveChange?: (responsive: boolean) => void;
  /** Responsive view settings control (e.g. a `StatusPopover`), shown only while `responsive` is on. */
  viewSettings?: ReactNode;
  /** Browser or host fullscreen control. */
  fullscreenControl?: ReactNode;
  /** Whether written pitch is active (false = concert pitch) */
  useWritten?: boolean;
  /** Called when user toggles concert/written pitch */
  onConcertPitchToggle?: (useWritten: boolean) => void;
}

function renderCenter(
  beatCountIssueCount: number | undefined,
  onRepairMeasures: (() => void) | undefined,
  onDismissBeatCountWarnings: (() => void) | undefined,
): ReactNode {
  if (!beatCountIssueCount || beatCountIssueCount <= 0) return null;
  return (
    <span className={styles.warning}>
      ⚠ {beatCountIssueCount} measure{beatCountIssueCount > 1 ? "s" : ""} with incorrect beat count
      {onRepairMeasures && (
        <Button
          variant="link"
          size="sm"
          label="Repair"
          onClick={onRepairMeasures}
          tooltip="Auto-repair: pad underfull measures with rests, truncate overfull measures"
        />
      )}
      {onDismissBeatCountWarnings && (
        <Button
          variant="link"
          size="sm"
          label="Dismiss"
          onClick={onDismissBeatCountWarnings}
          tooltip="Dismiss warning (leave measures as-is, e.g. for cadenzas or pickup bars)"
        />
      )}
    </span>
  );
}

export function WriteStatusBar({
  zoom,
  zoomLabel,
  minZoom,
  maxZoom,
  onZoomChange,
  onResetZoom,
  onZoomToFit,
  fitActive,
  onCalibrate,
  beatCountIssueCount,
  onRepairMeasures,
  onDismissBeatCountWarnings,
  viewMode = "page",
  onViewModeChange,
  responsive = false,
  onResponsiveChange,
  viewSettings,
  fullscreenControl,
  useWritten,
  onConcertPitchToggle,
  className,
  ariaLabel,
}: WriteStatusBarProps) {
  const right = (
    <>
      {onConcertPitchToggle && (
        <ButtonGroup
          options={[
            { value: "concert", label: "Concert" },
            { value: "written", label: "Written" },
          ]}
          value={useWritten ? "written" : "concert"}
          onChange={(v) => onConcertPitchToggle(v === "written")}
        />
      )}
      {onViewModeChange && (
        <StatusSelect
          value={responsive ? "responsive" : viewMode}
          onChange={(v) => {
            switch (v) {
              case "responsive":
                if (!responsive) onResponsiveChange?.(true);
                break;
              case "page":
              case "spread":
              case "spread-h":
              case "horizon":
                onViewModeChange(v);
                if (responsive) onResponsiveChange?.(false);
                break;
              default:
                throw new Error(`Unknown view mode: ${v}`);
            }
          }}
          options={[
            { value: "page", label: "Page" },
            { value: "spread", label: "Spread" },
            { value: "spread-h", label: "Spread (H)" },
            { value: "horizon", label: "Horizon" },
            ...(onResponsiveChange ? [{ value: "responsive", label: "Responsive" }] : []),
          ]}
          ariaLabel="View mode"
          tooltip="View mode"
        />
      )}
      {responsive && viewSettings}
      {!responsive && (
        <StatusZoomControls
          zoom={zoom}
          zoomLabel={zoomLabel}
          minZoom={minZoom}
          maxZoom={maxZoom}
          onZoomChange={onZoomChange}
          onResetZoom={onResetZoom}
          onZoomToFit={onZoomToFit}
          fitActive={fitActive}
          {...(onCalibrate ? { onCalibrate } : {})}
        />
      )}
      {fullscreenControl}
    </>
  );

  const center = renderCenter(beatCountIssueCount, onRepairMeasures, onDismissBeatCountWarnings);

  return <StatusBarShell {...(center ? { center } : {})} right={right} className={className} ariaLabel={ariaLabel} />;
}
