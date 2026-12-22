import { useState } from "react";
import { Button, FormInput, Select, type SelectOption } from "@viritura/ui";
import {
  CONNECTION_OPTIONS,
  FROM_NOTATION,
  LEGATO_SPEED_OPTIONS,
  MIXED,
  TECHNIQUE_OPTIONS,
  type OverrideSummaryValue,
  type PlaybackOverridePatch,
  type PlaybackOverrideSummary,
} from "../../playbackOverrides";
import { labelStyle, legendStyle, sectionStyle } from "./types";

export interface PlaybackSectionProps {
  summary: PlaybackOverrideSummary;
  onChange: (patch: PlaybackOverridePatch) => void;
}

function selectValue(summary: OverrideSummaryValue<string>): string {
  if (summary.kind === "mixed") return MIXED;
  return summary.kind === "value" ? summary.value : FROM_NOTATION;
}

function withDefaults(summary: OverrideSummaryValue<string>, options: readonly SelectOption[]): SelectOption[] {
  return [
    { value: FROM_NOTATION, label: "From notation" },
    ...(summary.kind === "mixed" ? [{ value: MIXED, label: "Mixed", disabled: true }] : []),
    ...options,
  ];
}

function offsetDraft(summary: OverrideSummaryValue<number>): string {
  return summary.kind === "value" ? String(summary.value) : "";
}

export function PlaybackSection({ summary, onChange }: PlaybackSectionProps) {
  const [offset, setOffset] = useState(() => offsetDraft(summary.offsetMs));
  const commitOffset = () => {
    const trimmed = offset.trim();
    if (trimmed === "") return onChange({ offsetMs: undefined });
    const value = Number(trimmed);
    if (!Number.isFinite(value)) return setOffset(offsetDraft(summary.offsetMs));
    const clamped = Math.round(Math.max(-500, Math.min(500, value)));
    setOffset(String(clamped));
    onChange({ offsetMs: clamped });
  };
  const changed =
    summary.technique.kind !== "notation" ||
    summary.connection.kind !== "notation" ||
    summary.legatoSpeed.kind !== "notation" ||
    summary.offsetMs.kind !== "notation";
  const pick = (field: "technique" | "connection" | "legatoSpeed") => (value: string) => {
    if (value === MIXED) return;
    onChange({ [field]: value === FROM_NOTATION ? undefined : value });
  };

  return (
    <fieldset style={sectionStyle} data-testid="notation-playback-section">
      <legend style={legendStyle}>Playback{summary.eventCount > 1 ? ` (${summary.eventCount} notes)` : ""}</legend>
      <label style={labelStyle}>
        Articulation
        <Select
          data-testid="notation-playback-technique"
          value={selectValue(summary.technique)}
          onValueChange={pick("technique")}
          options={withDefaults(summary.technique, TECHNIQUE_OPTIONS)}
        />
      </label>
      <label style={labelStyle}>
        Connection from previous note
        <Select
          data-testid="notation-playback-connection"
          value={selectValue(summary.connection)}
          onValueChange={pick("connection")}
          options={withDefaults(summary.connection, CONNECTION_OPTIONS)}
        />
      </label>
      <label style={labelStyle}>
        Legato speed
        <Select
          data-testid="notation-playback-legato-speed"
          value={selectValue(summary.legatoSpeed)}
          onValueChange={pick("legatoSpeed")}
          options={withDefaults(summary.legatoSpeed, LEGATO_SPEED_OPTIONS)}
        />
      </label>
      <label style={labelStyle}>
        Timing offset (ms)
        <FormInput
          data-testid="notation-playback-offset"
          inputMode="numeric"
          placeholder={summary.offsetMs.kind === "mixed" ? "Mixed" : "0"}
          value={offset}
          onChange={(event) => setOffset(event.target.value)}
          onBlur={commitOffset}
          onKeyDown={(event) => {
            if (event.key === "Enter") commitOffset();
          }}
        />
      </label>
      <Button
        data-testid="notation-playback-reset"
        size="sm"
        variant="ghost"
        disabled={!changed}
        onClick={() => {
          setOffset("");
          onChange({ technique: undefined, connection: undefined, legatoSpeed: undefined, offsetMs: undefined });
        }}
      >
        Reset to notation
      </Button>
    </fieldset>
  );
}
