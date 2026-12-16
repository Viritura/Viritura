import { Loader2, PanelBottom, Play, Square } from "lucide-react";
import { IconButton } from "@viritura/ui";
import { useClickSettingsStore } from "../store/clickSettingsStore";
import { clickPositionDisplay, describeClickBar } from "./barNavigation";
import { ClickPulse } from "./ClickPulse";
import type { useClickPlayer } from "./useClickPlayer";
import styles from "./ClickView.module.css";

interface ClickDockedTransportProps {
  player: ReturnType<typeof useClickPlayer>;
  active: boolean;
  canStart: boolean;
  barIndex: number;
  controlsVisible: boolean;
  onToggleControls: () => void;
  onTogglePlayback: () => void;
}

export function ClickDockedTransport({
  player,
  active,
  canStart,
  barIndex,
  controlsVisible,
  onToggleControls,
  onTogglePlayback,
}: ClickDockedTransportProps) {
  const flash = useClickSettingsStore((state) => state.flashMode);
  const { busy, document, program, elapsed, tempoPercent, getPlaybackTime } = player;
  const current = document?.bars[barIndex];
  const position =
    current && active && document && program
      ? clickPositionDisplay(current, document.timing, program, elapsed, tempoPercent)
      : undefined;
  return (
    <div className={styles.dockedTransport} role="group" aria-label="Click transport" aria-busy={busy}>
      {active && program && flash !== "off" && (
        <ClickPulse events={program.events} mode={flash} readTime={getPlaybackTime} />
      )}
      <IconButton
        tooltip={active ? "Stop click" : "Start click"}
        variant="primary"
        size="sm"
        disabled={busy || (!active && !canStart)}
        onClick={onTogglePlayback}
      >
        {busy ? <Loader2 className={styles.loading} size={16} /> : active ? <Square size={16} /> : <Play size={16} />}
      </IconButton>
      {current && !controlsVisible && (
        <output
          aria-label="Playback position"
          aria-description={position?.description ?? describeClickBar(current)}
          aria-live="off"
        >
          {position?.text ?? current.number}
        </output>
      )}
      <IconButton tooltip="Click controls" size="sm" active={controlsVisible} onClick={onToggleControls}>
        <PanelBottom size={16} />
      </IconButton>
    </div>
  );
}
