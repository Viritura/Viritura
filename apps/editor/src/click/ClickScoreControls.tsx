import { StatusBar, WriteStatusBar } from "@viritura/ui";
import type { ScoreFitMode, ScoreViewMode } from "@viritura/score-viewer-react";
import { formatZoomPercent, getLifeSizeZoom, useCalibrationRerender } from "../zoomScale";
import { MIN_ZOOM, MAX_ZOOM } from "../viewport";
import { ReaderViewPopover, setReaderResponsive, useReaderViewStore } from "../readerView";
import { FocusedFullscreenExit, FullscreenButton } from "../fullscreen";
import styles from "./ClickView.module.css";

export interface ClickScoreSettings {
  readonly viewIndex: number;
  readonly viewMode: ScoreViewMode;
  readonly zoom: number;
  readonly fitMode: ScoreFitMode;
  readonly fitRequest: number;
  readonly useWritten?: boolean;
}

interface ClickScoreControlsProps {
  readonly settings: ClickScoreSettings;
  readonly onChange: (settings: ClickScoreSettings) => void;
  readonly playing?: boolean;
}

export function ClickScoreControls({ settings, onChange, playing = false }: ClickScoreControlsProps) {
  useCalibrationRerender();
  const responsive = useReaderViewStore((state) => state.settings.responsive);
  const fitMode = settings.viewMode === "horizon" ? "height" : "page";
  // The top toolbar hides during a take, so playback keeps fullscreen reachable here.
  if (playing) {
    return <StatusBar ariaLabel="Click score view" className={styles.statusBar} right={<FullscreenButton />} />;
  }
  return (
    <WriteStatusBar
      ariaLabel="Click score view"
      className={styles.statusBar}
      viewMode={
        settings.viewMode === "spread-horizontal" || settings.viewMode === "horizontal" ? "spread-h" : settings.viewMode
      }
      onViewModeChange={(viewMode) =>
        onChange({
          ...settings,
          viewMode: viewMode === "spread-h" ? "spread-horizontal" : viewMode,
          fitMode: viewMode === "horizon" ? "height" : "page",
        })
      }
      useWritten={settings.useWritten}
      onConcertPitchToggle={(useWritten) => onChange({ ...settings, useWritten })}
      zoom={settings.zoom}
      zoomLabel={formatZoomPercent(settings.zoom)}
      minZoom={MIN_ZOOM}
      maxZoom={MAX_ZOOM}
      onZoomChange={(zoom) => onChange({ ...settings, fitMode: "none", zoom })}
      onResetZoom={() => onChange({ ...settings, fitMode: "none", zoom: getLifeSizeZoom() })}
      onZoomToFit={() => onChange({ ...settings, fitMode, fitRequest: settings.fitRequest + 1 })}
      fitActive={settings.fitMode === fitMode}
      responsive={responsive}
      onResponsiveChange={setReaderResponsive}
      viewSettings={<ReaderViewPopover scoreIndex={settings.viewIndex} />}
      fullscreenControl={<FocusedFullscreenExit />}
    />
  );
}
