import { useCallback, useState, type CSSProperties, type ReactNode } from "react";
import { AudioWaveform, ShieldCheck, Waves } from "lucide-react";
import { REVERB_PRESETS } from "@viritura/audio";
import type { ReverbPreset } from "@viritura/audio";
import { usePlaybackActions } from "@viritura/playback";
import { Button, Collapsible, Select, Slider } from "@viritura/ui";
import {
  useAudioRenderModeStore,
  useFxChainDialogStore,
  useFxChainStore,
  isDesktopHost,
} from "../../instrumentProfiles";
import styles from "../MixerPanel.module.css";

export function MasterFX() {
  const { setReverbPreset, setReverbWet, setAirEQGain, setLimiterThreshold, setLimiterRatio } = usePlaybackActions();
  const nativeMode = useAudioRenderModeStore((state) => state.mode) === "native" && isDesktopHost();

  const [presetId, setPresetId] = useState("musikvereinsaal");
  const [wetLevel, setWetLevel] = useState(0.25);
  const [eqGain, setEqGain] = useState(2.5);
  const [threshold, setThreshold] = useState(-6);
  const [ratio, setRatio] = useState(4);
  const presets: ReverbPreset[] = REVERB_PRESETS;

  const handlePresetChange = useCallback(
    (id: string) => {
      setPresetId(id);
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
              <span className={styles.fxLabel}>Wet</span>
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
                tooltip={`Wet: ${Math.round(wetLevel * 100)}%`}
              />
              <span className={styles.readout}>{Math.round(wetLevel * 100)}</span>
            </div>
          </FxGroup>
        )}
        <FxGroup icon={<AudioWaveform size={12} />} title="Air EQ">
          <div className={styles.fxRow}>
            <span className={styles.fxLabel}>8 kHz</span>
            <Slider
              value={eqGain}
              min={-6}
              max={8}
              step={0.5}
              center={0}
              onChange={(value) => {
                setEqGain(value);
                setAirEQGain(value);
              }}
              ariaLabel="Air EQ gain"
              tooltip={`${eqGain > 0 ? "+" : ""}${eqGain} dB`}
            />
            <span className={styles.readout}>
              {eqGain > 0 ? "+" : ""}
              {eqGain}
            </span>
          </div>
        </FxGroup>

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
  const plugins = useFxChainStore((state) => state.config.reverb.plugins);
  const openFxChain = useFxChainDialogStore((state) => state.openFxChain);
  if (!isDesktopHost()) return null;

  const summary =
    plugins.length === 0
      ? "No effects"
      : plugins.length === 1
        ? plugins[0]!.pluginName
        : `${plugins[0]!.pluginName} +${plugins.length - 1}`;

  return (
    <FxGroup icon={<Waves size={12} />} title="VST Reverb">
      <div className={styles.fxRowSelect}>
        <span className={styles.fxLabel}>Chain</span>
        <span className={styles.readout} style={FX_SUMMARY_STYLE}>
          {summary}
        </span>
        <Button variant="ghost" size="sm" onClick={() => openFxChain("reverb")}>
          Fx
        </Button>
      </div>
    </FxGroup>
  );
}

function VstMasterGroup() {
  const plugins = useFxChainStore((state) => state.config.master.plugins);
  const openFxChain = useFxChainDialogStore((state) => state.openFxChain);
  if (!isDesktopHost()) return null;

  const summary =
    plugins.length === 0 ? "No effects" : plugins.length === 1 ? plugins[0]!.pluginName : `${plugins.length} effects`;

  return (
    <FxGroup icon={<ShieldCheck size={12} />} title="VST Master FX">
      <div className={styles.fxRowSelect}>
        <span className={styles.fxLabel}>Chain</span>
        <span className={styles.readout} style={FX_SUMMARY_STYLE}>
          {summary}
        </span>
        <Button variant="ghost" size="sm" onClick={() => openFxChain("master")}>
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
