import { useCallback, useState } from "react";
import { ChevronDown, ChevronRight, TriangleAlert, Volume2, VolumeX } from "lucide-react";
import { Button, IconButton } from "@viritura/ui";
import { CHORDS_PART_ID, type Part, type Score } from "@viritura/core";
import { useMixerActions, type MixerChannelState, type MixerGroupState } from "../../store/mixerStore";
import { SoundPicker, type PartSoundSourceChange } from "../mixerSoundPicker";
import { FaderBar } from "./FaderBar";
import type { MixerPartInfo } from "./types";
import styles from "../MixerPanel.module.css";

const MUTE_ACTIVE_COLOR = "rgb(217, 74, 74)";
const SOLO_ACTIVE_COLOR = "rgb(218, 165, 70)";
const MASTER_ERROR_ICON_STYLE = { color: "var(--error)", flexShrink: 0 } as const;
const MASTER_DIM_ICON_STYLE = { color: "var(--text-muted)", flexShrink: 0 } as const;
const DEFAULT_GROUP_STATE: MixerGroupState = { volume: 1, muted: false, solo: false };

function ToggleM({ active, label, onClick }: { active: boolean; label: string; onClick: () => void }) {
  return (
    <IconButton size="xs" active={active} activeColor={MUTE_ACTIVE_COLOR} tooltip={label} onClick={onClick}>
      M
    </IconButton>
  );
}

function ToggleS({ active, label, onClick }: { active: boolean; label: string; onClick: () => void }) {
  return (
    <IconButton size="xs" active={active} activeColor={SOLO_ACTIVE_COLOR} tooltip={label} onClick={onClick}>
      S
    </IconButton>
  );
}

interface FamilySectionProps {
  label: string;
  parts: MixerPartInfo[];
  score?: Score | null;
  onSoundSourceChange: (change: PartSoundSourceChange) => void;
  partIndices: number[];
  mixer: {
    channels: MixerChannelState[];
    groups: Record<string, MixerGroupState>;
  };
  anyChannelSolo: boolean;
  anyGroupSolo: boolean;
  actions: ReturnType<typeof useMixerActions>;
  spatialControlDisabled: boolean;
}

export function FamilySection({
  label,
  parts,
  score,
  onSoundSourceChange,
  partIndices,
  mixer,
  anyChannelSolo,
  anyGroupSolo,
  actions,
  spatialControlDisabled,
}: FamilySectionProps) {
  const [open, setOpen] = useState(true);
  const group = mixer.groups[label] ?? DEFAULT_GROUP_STATE;
  const groupDimmed = anyGroupSolo && !group.solo;
  const handleGroupVolume = useCallback((value: number) => actions.setGroupVolume(label, value), [label, actions]);
  const handleGroupMute = useCallback(() => actions.toggleGroupMute(label), [label, actions]);
  const handleGroupSolo = useCallback(() => actions.toggleGroupSolo(label), [label, actions]);
  const stop = (event: React.MouseEvent) => event.stopPropagation();

  return (
    <section className={styles.group} data-dimmed={groupDimmed ? "true" : undefined}>
      <div className={styles.groupHeader}>
        <IconButton
          size="xs"
          onClick={() => setOpen((previous) => !previous)}
          tooltip={open ? `Collapse ${label}` : `Expand ${label}`}
          aria-expanded={open}
        >
          {open ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
        </IconButton>
        <FaderBar
          className={styles.groupFader}
          value={group.volume}
          onChange={handleGroupVolume}
          ariaLabel={`${label} bus volume`}
        >
          <span className={styles.groupName}>{label}</span>
        </FaderBar>
        <span className={styles.toggles} onClick={stop}>
          <ToggleM active={group.muted} label={`Mute ${label} bus`} onClick={handleGroupMute} />
          <ToggleS active={group.solo} label={`Solo ${label} bus`} onClick={handleGroupSolo} />
        </span>
      </div>
      {open && (
        <div className={styles.groupTracks}>
          {partIndices.map((index) => {
            const part = parts.find((item) => item.index === index);
            const channel = mixer.channels[index];
            if (!part || !channel) return null;
            const trackDimmed = (anyChannelSolo && !channel.solo) || (anyGroupSolo && !group.solo);
            return (
              <ChannelStrip
                key={index}
                partIndex={index}
                name={part.name}
                part={score?.parts[index]}
                score={score}
                onSoundSourceChange={onSoundSourceChange}
                channel={channel}
                dimmed={trackDimmed}
                onVolumeChange={actions.setVolume}
                onToggleMute={actions.toggleMute}
                onToggleSolo={actions.toggleSolo}
                onToggleSpatialMode={actions.toggleSpatialMode}
                spatialControlDisabled={spatialControlDisabled}
              />
            );
          })}
        </div>
      )}
    </section>
  );
}

interface ChannelStripProps {
  partIndex: number;
  name: string;
  part?: Part;
  score?: Score | null;
  channel: MixerChannelState;
  dimmed: boolean;
  onVolumeChange: (partIndex: number, volume: number) => void;
  onToggleMute: (partIndex: number) => void;
  onToggleSolo: (partIndex: number) => void;
  onToggleSpatialMode: (partIndex: number) => void;
  spatialControlDisabled: boolean;
  onSoundSourceChange: (change: PartSoundSourceChange) => void;
  derived?: boolean;
  diagnostic?: string;
}

export function ChannelStrip({
  partIndex,
  name,
  part,
  score,
  channel,
  dimmed,
  onVolumeChange,
  onToggleMute,
  onToggleSolo,
  onToggleSpatialMode,
  spatialControlDisabled,
  onSoundSourceChange,
  derived = false,
  diagnostic,
}: ChannelStripProps) {
  return (
    <div
      className={styles.track}
      data-dimmed={dimmed ? "true" : undefined}
      data-testid={`mixer-channel-${partIndex}`}
      data-part-id={derived ? CHORDS_PART_ID : part?.id}
    >
      <FaderBar
        className={styles.channelFader}
        value={channel.volume}
        onChange={(value) => onVolumeChange(partIndex, value)}
        ariaLabel={`Volume ${name}`}
      >
        {name}
      </FaderBar>
      <span className={styles.channelControls}>
        <ToggleM active={channel.muted} label={`Mute ${name}`} onClick={() => onToggleMute(partIndex)} />
        <ToggleS active={channel.solo} label={`Solo ${name}`} onClick={() => onToggleSolo(partIndex)} />
        {!derived && (
          <SoundPicker part={part} score={score} partDisplayName={name} onSoundSourceChange={onSoundSourceChange} />
        )}
        {!derived && (
          <Button
            size="xs"
            active={channel.spatialMode === "stage"}
            disabled={spatialControlDisabled}
            ariaLabel={`${name} spatial mode: ${channel.spatialMode === "stage" ? "Stage" : "Stereo"}`}
            tooltip={
              spatialControlDisabled
                ? `Spatial mode is unavailable while Native playback owns ${name}`
                : channel.spatialMode === "stage"
                  ? `3D Stage: ${name} uses left/right position and depth`
                  : `2D Stereo: ${name} uses left/right position without depth`
            }
            onClick={() => onToggleSpatialMode(partIndex)}
          >
            {channel.spatialMode === "stage" ? "3D" : "2D"}
          </Button>
        )}
      </span>
      {diagnostic && (
        <span className={styles.chordDiagnostic} role="status">
          <TriangleAlert size={12} aria-hidden="true" />
          {diagnostic}
        </span>
      )}
    </div>
  );
}

export function MasterStrip({
  volume,
  muted,
  onVolumeChange,
  onToggleMute,
}: {
  volume: number;
  muted: boolean;
  onVolumeChange: (value: number) => void;
  onToggleMute: () => void;
}) {
  return (
    <div className={`${styles.track} ${styles.masterTrack}`} data-testid="mixer-master">
      <FaderBar className={styles.masterFader} value={volume} onChange={onVolumeChange} ariaLabel="Master Volume">
        <span className={styles.masterLabel}>
          {muted ? (
            <VolumeX size={12} style={MASTER_ERROR_ICON_STYLE} />
          ) : (
            <Volume2 size={12} style={MASTER_DIM_ICON_STYLE} />
          )}
          Master
        </span>
      </FaderBar>
      <span className={styles.toggles}>
        <ToggleM active={muted} label="Mute Master" onClick={onToggleMute} />
      </span>
    </div>
  );
}
