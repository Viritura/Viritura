import { useState } from "react";
import type { Glissando } from "@viritura/core";
import { Checkbox, FormInput, Select } from "@viritura/ui";
import { errorStyle, labelStyle, legendStyle, mergeFocusedSectionStyle } from "./types";
import type { InspectorSection } from "./notationInspectorMeta";

const KIND_OPTIONS = [
  { value: "glissando", label: "Glissando" },
  { value: "portamento", label: "Portamento" },
] as const;

const STYLE_OPTIONS = [
  { value: "straight", label: "Straight" },
  { value: "wavy", label: "Wavy" },
] as const;

export interface GlissandoSectionProps {
  glissando: Glissando;
  harpPedalDefault: boolean;
  focusedSection: InspectorSection | null;
  error: string | null;
  onTargetChange: (value: string) => void;
  onKindChange: (value: string) => void;
  onStyleChange: (value: string) => void;
  onPlaybackTypeChange: (value: string) => void;
  onTextVisibleChange: (visible: boolean) => void;
  onTextChange: (value: string) => void;
}

export function GlissandoSection({
  glissando,
  harpPedalDefault,
  focusedSection,
  error,
  onTargetChange,
  onKindChange,
  onStyleChange,
  onPlaybackTypeChange,
  onTextVisibleChange,
  onTextChange,
}: GlissandoSectionProps) {
  const [targetDraft, setTargetDraft] = useState(glissando.target);

  const commitTarget = () => {
    if (targetDraft !== glissando.target) onTargetChange(targetDraft);
  };

  return (
    <fieldset style={mergeFocusedSectionStyle("glissando", focusedSection)}>
      <legend style={legendStyle}>Glissando / portamento</legend>
      <label style={labelStyle}>
        Type
        <Select
          data-testid="notation-glissando-kind"
          value={glissando.kind ?? "glissando"}
          onValueChange={onKindChange}
          options={[...KIND_OPTIONS]}
        />
      </label>
      <label style={labelStyle}>
        Line style
        <Select
          data-testid="notation-glissando-style"
          value={glissando.style ?? "straight"}
          onValueChange={onStyleChange}
          options={[...STYLE_OPTIONS]}
        />
      </label>
      <label style={labelStyle}>
        Playback type
        <Select
          data-testid="notation-glissando-playback-type"
          value={
            glissando.playbackType ??
            (glissando.kind === "portamento" ? "pitch-bend" : harpPedalDefault ? "harp-pedals" : "diatonic")
          }
          onValueChange={onPlaybackTypeChange}
          options={[
            { value: "chromatic", label: "Chromatic" },
            ...(harpPedalDefault
              ? [{ value: "harp-pedals", label: "Harp pedals" }]
              : [{ value: "diatonic", label: "Diatonic" }]),
            { value: "pitch-bend", label: "Pitch bend" },
            ...(harpPedalDefault && glissando.playbackType === "diatonic"
              ? [{ value: "diatonic", label: "Diatonic (saved setting)", disabled: true }]
              : !harpPedalDefault && glissando.playbackType === "harp-pedals"
                ? [{ value: "harp-pedals", label: "Harp pedals (saved setting)", disabled: true }]
                : []),
          ]}
        />
      </label>
      <label style={labelStyle}>
        Target event ID
        <FormInput
          data-testid="notation-glissando-target"
          value={targetDraft}
          onChange={(event) => setTargetDraft(event.target.value)}
          onBlur={commitTarget}
          onKeyDown={(event) => {
            if (event.key === "Enter") commitTarget();
          }}
        />
      </label>
      <Checkbox
        data-testid="notation-glissando-show-text"
        label="Show text"
        checked={glissando.text !== undefined && glissando.showText !== false}
        onChange={(event) => onTextVisibleChange(event.target.checked)}
      />
      {glissando.text !== undefined && glissando.showText !== false && (
        <label style={labelStyle}>
          Display text
          <FormInput
            data-testid="notation-glissando-text"
            value={glissando.text}
            onChange={(event) => onTextChange(event.target.value)}
          />
        </label>
      )}
      {error && <div style={errorStyle}>{error}</div>}
    </fieldset>
  );
}
