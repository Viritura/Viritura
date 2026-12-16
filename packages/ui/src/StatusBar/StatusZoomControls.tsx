/**
 * StatusZoomControls: slider + percentage menu. Lives next to `StatusSelect`
 * so editor surfaces (Write StatusBar, Engrave/Publish PreviewStatusBar)
 * compose the same zoom UX from the same primitives.
 *
 * Display label is passed in by the caller (`zoomLabel`) so calibration-
 * dependent formatting stays an editor concern.
 */
import { useCallback, useContext } from "react";
import * as DropdownMenu from "@radix-ui/react-dropdown-menu";
import { Check, ChevronDown, RotateCcw, Scaling } from "lucide-react";
import { Button } from "../Button/Button";
import { PortalContainer } from "../PortalContainer";
import { Slider } from "../Slider/Slider";
import { useStatusDock } from "../WorkspaceShell";
import styles from "./StatusZoomControls.module.css";

export interface StatusZoomControlsProps {
  /** Current zoom level (1.0 = 100%) — drives the slider. */
  zoom: number;
  /** Pre-formatted percentage label (e.g. `"100%"`). */
  zoomLabel: string;
  /** Minimum allowed zoom. */
  minZoom: number;
  /** Maximum allowed zoom. */
  maxZoom: number;
  /** Called when user moves the slider. */
  onZoomChange: (zoom: number) => void;
  /** Called when user selects Reset to 100% from the zoom menu. */
  onResetZoom: () => void;
  /** Fit the current page/spread or Horizon staff height to the viewport. */
  onZoomToFit?: () => void;
  /** Whether automatic view fitting is active. */
  fitActive?: boolean;
  /** Width of the slider in px. @default 80 */
  sliderWidth?: number;
}

export function StatusZoomControls({
  zoom,
  zoomLabel,
  minZoom,
  maxZoom,
  onZoomChange,
  onResetZoom,
  onZoomToFit,
  fitActive,
  sliderWidth = 80,
}: StatusZoomControlsProps) {
  const handleSliderChange = useCallback((value: number) => onZoomChange(value), [onZoomChange]);
  const { vertical, overlaySide } = useStatusDock();
  const portal = useContext(PortalContainer);

  return (
    <div className={styles.group}>
      <Slider
        min={minZoom}
        max={maxZoom}
        step={0.05}
        value={zoom}
        onChange={handleSliderChange}
        width={sliderWidth}
        orientation={vertical ? "vertical" : "horizontal"}
        ariaLabel="Zoom slider"
      />
      <DropdownMenu.Root modal={false}>
        <DropdownMenu.Trigger asChild>
          <Button
            variant={vertical ? "default" : "ghost"}
            size="sm"
            className={vertical ? styles.compactTrigger : undefined}
            tooltip="Zoom options"
            tooltipSide={overlaySide}
            ariaLabel="Zoom options"
          >
            <span>{zoomLabel}</span>
            <ChevronDown className={styles.triggerChevron} size={10} aria-hidden="true" />
          </Button>
        </DropdownMenu.Trigger>
        <DropdownMenu.Portal container={portal}>
          <DropdownMenu.Content
            className={styles.menu}
            aria-label="Zoom options"
            side={overlaySide}
            align={vertical ? "center" : "end"}
            sideOffset={6}
            collisionPadding={8}
          >
            <DropdownMenu.Item className={styles.menuItem} onSelect={onResetZoom}>
              <RotateCcw size={14} aria-hidden="true" />
              <span>Reset to 100%</span>
            </DropdownMenu.Item>
            {onZoomToFit && (
              <DropdownMenu.Item className={styles.menuItem} onSelect={onZoomToFit}>
                <Scaling size={14} aria-hidden="true" />
                <span>Fit view</span>
                {fitActive && <Check className={styles.fitActive} size={14} aria-hidden="true" />}
              </DropdownMenu.Item>
            )}
          </DropdownMenu.Content>
        </DropdownMenu.Portal>
      </DropdownMenu.Root>
    </div>
  );
}
