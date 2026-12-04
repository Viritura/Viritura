import { useMemo } from "react";
import { CHORDS_PART_ID, resolveChordSymbol, type GlobalMeasure } from "@viritura/core";
import { PanelHeader, CascadingMenu } from "@viritura/ui";
import type { CascadingMenuItem } from "@viritura/ui";
import type { VstInstrumentProfile } from "@viritura/instrument-profiles";
import { FxChainDialog, isDesktopHost, useAudioRenderModeStore, useInstrumentProfiles } from "../instrumentProfiles";
import { useMixer, useMixerActions, useMixerPartSync } from "../store/mixerStore";
import { extractFamilyGroups } from "../store/familyGroups";
import { ChannelStrip, FamilySection, FaderBar, MasterFX, MasterStrip } from "./mixer";
import type { MixerPanelProps } from "./mixer";
import styles from "./MixerPanel.module.css";

export type { MixerPanelProps, MixerPartInfo } from "./mixer";

function chordRowState(measures: GlobalMeasure[] | undefined) {
  let present = false;
  for (const measure of measures ?? []) {
    for (const symbol of measure.chordSymbols ?? []) {
      present = true;
      const resolution = resolveChordSymbol(symbol);
      if (resolution.status === "unsupported") return { present, diagnostic: resolution.message };
    }
  }
  return { present, diagnostic: undefined };
}

function AssignAllControl({ onAssign }: { onAssign: (profile: VstInstrumentProfile) => void }) {
  const profiles = useInstrumentProfiles();
  const items = useMemo<CascadingMenuItem[]>(
    () =>
      profiles.map((profile) => ({ id: profile.id, label: profile.displayName, onSelect: () => onAssign(profile) })),
    [profiles, onAssign],
  );
  if (items.length === 0) return null;
  return <CascadingMenu ariaLabel="Assign all instruments to a profile" label="Assign all" items={items} />;
}

export function MixerPanel({ parts, score, onSoundSourceChange, onAssignAllToProfile }: MixerPanelProps) {
  const measures = score?.global.measures;
  const chords = useMemo(() => chordRowState(measures), [measures]);
  const chordsPartIndex = score?.parts.length ?? parts.length;
  useMixerPartSync(chordsPartIndex, chords.present);
  const mixer = useMixer();
  const actions = useMixerActions();
  const chordsChannel = mixer.chordsPartIndex === chordsPartIndex ? mixer.channels[chordsPartIndex] : undefined;
  const anyChannelSolo = mixer.channels.some((channel) => channel.solo);
  const anyGroupSolo = useMemo(() => {
    for (const id in mixer.groups) {
      if (mixer.groups[id]!.solo) return true;
    }
    return false;
  }, [mixer.groups]);
  const familyGroups = useMemo(() => extractFamilyGroups(score ?? null, parts), [score, parts]);
  const nativeMode = useAudioRenderModeStore((state) => state.mode) === "native" && isDesktopHost();

  return (
    <div className={styles.panel}>
      <PanelHeader
        title="Mixer"
        subtitle="Levels, panning, and effects per part."
        actions={nativeMode && onAssignAllToProfile ? <AssignAllControl onAssign={onAssignAllToProfile} /> : undefined}
      />
      <div className={`${styles.groupList} viritura-scroll`}>
        {familyGroups.map((group) => (
          <FamilySection
            key={group.label}
            label={group.label}
            parts={parts}
            score={score}
            onSoundSourceChange={onSoundSourceChange}
            partIndices={group.partIndices}
            mixer={mixer}
            anyChannelSolo={anyChannelSolo}
            anyGroupSolo={anyGroupSolo}
            actions={actions}
            spatialControlDisabled={nativeMode}
          />
        ))}
        {chords.present && chordsChannel && (
          <div className={styles.groupTracks}>
            <ChannelStrip
              key={CHORDS_PART_ID}
              partIndex={chordsPartIndex}
              name="Chords"
              derived
              diagnostic={chords.diagnostic}
              channel={chordsChannel}
              dimmed={(anyChannelSolo && !chordsChannel.solo) || anyGroupSolo}
              onVolumeChange={actions.setVolume}
              onToggleMute={actions.toggleMute}
              onToggleSolo={actions.toggleSolo}
              onToggleSpatialMode={actions.toggleSpatialMode}
              spatialControlDisabled
              onSoundSourceChange={onSoundSourceChange}
            />
          </div>
        )}
        <div className={styles.groupTracks}>
          <div className={styles.track}>
            <FaderBar
              className={styles.channelFader}
              value={mixer.metronomeVolume}
              onChange={actions.setMetronomeVolume}
              ariaLabel="Volume Metronome"
              maxDb={0}
            >
              Metronome
            </FaderBar>
          </div>
        </div>
      </div>

      <div className={styles.master}>
        <MasterStrip
          volume={mixer.masterVolume}
          muted={mixer.masterMuted}
          onVolumeChange={actions.setMasterVolume}
          onToggleMute={actions.toggleMasterMute}
        />
        <MasterFX />
      </div>
      <FxChainDialog />
    </div>
  );
}
