import { useCallback, useState } from "react";
import { SectionLabel, useStatusDock } from "@viritura/ui";
import { usePlaybackActions, usePlaybackState } from "@viritura/playback";
import {
  frameDuration,
  frameForSeconds,
  frameRateById,
  secondsForFrame,
  useVideoSyncActions,
  useVideoSyncState,
} from "@viritura/video-sync";
import { CurrentPosition, PictureTimebase, TimecodeOrigin } from "./timecode";
import styles from "./TimecodePanel.module.css";

type OpenEditor = "position" | "timebase" | "origin" | null;

export interface TimecodePanelProps {
  readonly placement?: "panel" | "toolbar";
}

export function TimecodePanel({ placement = "panel" }: TimecodePanelProps) {
  const { vertical } = useStatusDock();
  const state = useVideoSyncState();
  const playback = usePlaybackState();
  const playbackActions = usePlaybackActions();
  const [openEditor, setOpenEditor] = useState<OpenEditor>(null);

  const rate = frameRateById(state.frameRateId);
  const scoreSeconds = playback.playheadPosition?.timeSeconds ?? 0;
  const pictureSeconds = scoreSeconds + state.pictureOffsetSeconds;
  const startFrames = Math.round(state.startTimecodeSeconds / frameDuration(rate));

  const step = useCallback(
    (frames: number) => {
      // Snap to a frame before stepping, and seek the transport rather than the video element.
      const stepRate = frameRateById(state.frameRateId);
      const target = secondsForFrame(frameForSeconds(pictureSeconds, stepRate) + frames, stepRate);
      playbackActions.seek(Math.max(0, target - state.pictureOffsetSeconds));
    },
    [pictureSeconds, state.frameRateId, playbackActions, state.pictureOffsetSeconds],
  );

  const jumpToTimecode = useCallback(
    (seconds: number) => {
      playbackActions.seek(Math.max(0, seconds - startFrames * frameDuration(rate) - state.pictureOffsetSeconds));
    },
    [playbackActions, rate, startFrames, state.pictureOffsetSeconds],
  );

  return (
    <div
      className={placement === "toolbar" ? styles.toolbar : styles.panel}
      data-editing={openEditor === "position"}
      data-vertical={vertical || undefined}
    >
      {placement === "panel" && <SectionLabel className={styles.sectionLabel} label="Timecode" />}

      <CurrentPosition
        pictureSeconds={pictureSeconds}
        rate={rate}
        startFrames={startFrames}
        onJump={jumpToTimecode}
        onStep={step}
        editing={openEditor === "position"}
        vertical={vertical}
        onEditingChange={(editing) => setOpenEditor(editing ? "position" : null)}
      />
    </div>
  );
}

export interface PictureTimingSettingsProps {
  readonly onEditingChange?: (editing: boolean) => void;
}

/** Clip-specific timing controls, shown only while setting up the picture. */
export function PictureTimingSettings({ onEditingChange }: PictureTimingSettingsProps) {
  const state = useVideoSyncState();
  const actions = useVideoSyncActions();
  const [openEditor, setOpenEditor] = useState<Exclude<OpenEditor, "position">>(null);
  const rate = frameRateById(state.frameRateId);
  const startFrames = Math.round(state.startTimecodeSeconds / frameDuration(rate));
  const changeEditor = (editor: Exclude<OpenEditor, "position">) => {
    setOpenEditor(editor);
    onEditingChange?.(editor !== null);
  };

  return (
    <div className={styles.timingSettings}>
      <PictureTimebase
        state={state}
        selectedRate={rate}
        editing={openEditor === "timebase"}
        onEditingChange={(editing) => changeEditor(editing ? "timebase" : null)}
      />
      <TimecodeOrigin
        state={state}
        rate={rate}
        startFrames={startFrames}
        onChange={actions.setStartTimecode}
        editing={openEditor === "origin"}
        onEditingChange={(editing) => changeEditor(editing ? "origin" : null)}
      />
    </div>
  );
}
