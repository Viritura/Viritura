import { useCallback, useState, type CSSProperties, type ReactNode } from "react";
import { ShieldCheck, Waves } from "lucide-react";
import { REVERB_PRESETS, reverbPresetWetLevel } from "@viritura/audio";
import type { ReverbPreset } from "@viritura/audio";
import { usePlaybackActions } from "@viritura/playback";
import { Button, Collapsible, Select, Slider } from "@viritura/ui";
import {
  useAudioRenderModeStore,
  useFxChainDialogStore,
  useFxChainStore,
  isDesktopHost,
  type FxChannelId,
  type FxPluginEntry,
} from "../../instrumentProfiles";
import styles from "../MixerPanel.module.css";

export function MasterFX() {
  const {
    setReverbPreset,
    setReverbWet,
    setLimiterThreshold,
    setLimiterRatio,
    setRoomReflectionLevel,
    getMasterFxSettings,
  } = usePlaybackActions();
  const nativeMode = useAudioRenderModeStore((state) => state.mode) === "native" && isDesktopHost();

  // The engine owns these settings; the panel remounts with each activity switch.
  const [initial] = useState(getMasterFxSettings);
  const [presetId, setPresetId] = useState(initial.reverbPresetId);
  const [wetLevel, setWetLevel] = useState(initial.reverbWet);
  const [reflectionLevel, setReflectionLevel] = useState(initial.roomReflectionLevel);
  const [threshold, setThreshold] = useState(initial.limiterThresholdDb);
  const [ratio, setRatio] = useState(initial.limiterRatio);
  const presets: ReverbPreset[] = REVERB_PRESETS;

  const handlePresetChange = useCallback(
    (id: string) => {
      setPresetId(id);
      setWetLevel(reverbPresetWetLevel(id));
      void setReverbPreset(id);
    },
    [setReverbPreset],
  );

  return (
    <Collapsible title="Master FX">
      <div className={styles.fxBody}>
        {nativeMode ? (
          <>
            <VstReverbGroup />
            <VstMasterGroup />
          </>
        ) : (
          <FxGroup icon={<Waves size={12} />} title="Reverb">
            <div className={styles.fxRowSelect}>
              <span className={styles.fxLabel}>Room</span>
              <Select
                value={presetId}
                onValueChange={handlePresetChange}
                options={presets.map((preset) => ({ value: preset.id, label: preset.name }))}
              />
            </div>
            <div className={styles.fxRow}>
              <span className={styles.fxLabel}>Return</span>
              <Slider
                value={wetLevel}
                min={0}
                max={1}
                step={0.01}
                onChange={(value) => {
                  setWetLevel(value);
                  setReverbWet(value);
                }}
                ariaLabel="Reverb wet"
                tooltip={`Reverb return: ${Math.round(wetLevel * 100)}%`}
              />
              <span className={styles.readout}>{Math.round(wetLevel * 100)}</span>
            </div>
            <div className={styles.fxRow}>
              <span className={styles.fxLabel}>Reflections</span>
              <Slider
                value={reflectionLevel}
                min={0}
                max={1.5}
                step={0.01}
                onChange={(value) => {
                  setReflectionLevel(value);
                  setRoomReflectionLevel(value);
                }}
                ariaLabel="Close reflections level"
                tooltip={`Close reflections: ${Math.round(reflectionLevel * 100)}% (100% = room-calculated level)`}
              />
              <span className={styles.readout}>{Math.round(reflectionLevel * 100)}</span>
            </div>
          </FxGroup>
        )}
        <FxGroup icon={<ShieldCheck size={12} />} title="Limiter">
          <div className={styles.fxRow}>
            <span className={styles.fxLabel}>Thresh</span>
            <Slider
              value={threshold}
              min={-24}
              max={0}
              step={1}
              onChange={(value) => {
                setThreshold(value);
                setLimiterThreshold(value);
              }}
              ariaLabel="Limiter threshold"
              tooltip={`${threshold} dB`}
            />
            <span className={styles.readout}>{threshold}</span>
          </div>
          <div className={styles.fxRow}>
            <span className={styles.fxLabel}>Ratio</span>
            <Slider
              value={ratio}
              min={1}
              max={20}
              step={1}
              onChange={(value) => {
                setRatio(value);
                setLimiterRatio(value);
              }}
              ariaLabel="Limiter ratio"
              tooltip={`${ratio}:1`}
            />
            <span className={styles.readout}>{ratio}:1</span>
          </div>
        </FxGroup>
      </div>
    </Collapsible>
  );
}

const FX_SUMMARY_STYLE: CSSProperties = {
  flex: 1,
  minWidth: 0,
  overflow: "hidden",
  textOverflow: "ellipsis",
  whiteSpace: "nowrap",
  textAlign: "left",
};

function VstReverbGroup() {
  return (
    <VstChainGroup
      chain="reverb"
      icon={<Waves size={12} />}
      title="VST Reverb"
      summarizeMany={(plugins) => `${plugins[0]!.pluginName} +${plugins.length - 1}`}
    />
  );
}

function VstMasterGroup() {
  return (
    <VstChainGroup
      chain="master"
      icon={<ShieldCheck size={12} />}
      title="VST Master FX"
      summarizeMany={(plugins) => `${plugins.length} effects`}
    />
  );
}

/** Desktop-only row summarizing one native FX chain, with a button opening its editor. */
function VstChainGroup({
  chain,
  icon,
  title,
  summarizeMany,
}: {
  chain: FxChannelId;
  icon: ReactNode;
  title: string;
  /** Summary for chains holding two or more plugins. */
  summarizeMany: (plugins: readonly FxPluginEntry[]) => string;
}) {
  const plugins = useFxChainStore((state) => state.config[chain].plugins);
  const openFxChain = useFxChainDialogStore((state) => state.openFxChain);
  if (!isDesktopHost()) return null;

  const summary =
    plugins.length === 0 ? "No effects" : plugins.length === 1 ? plugins[0]!.pluginName : summarizeMany(plugins);

  return (
    <FxGroup icon={icon} title={title}>
      <div className={styles.fxRowSelect}>
        <span className={styles.fxLabel}>Chain</span>
        <span className={styles.readout} style={FX_SUMMARY_STYLE}>
          {summary}
        </span>
        <Button variant="ghost" size="sm" onClick={() => openFxChain(chain)}>
          Fx
        </Button>
      </div>
    </FxGroup>
  );
}

function FxGroup({ icon, title, children }: { icon: ReactNode; title: string; children: ReactNode }) {
  return (
    <div className={styles.fxGroup}>
      <span className={styles.fxGroupHeader}>
        {icon}
        {title}
      </span>
      {children}
    </div>
  );
}
