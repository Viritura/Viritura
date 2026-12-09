import type { CSSProperties } from "react";
import { Button, FormField, Select, type SelectOption } from "@viritura/ui";
import {
  effectiveInstrumentNameDisplay,
  type InstrumentNameDisplayPolicy,
  type InstrumentNameDisplaySettings,
  type InstrumentNameDisplaySource,
} from "./instrumentNameDisplay";
import type { Score } from "@viritura/core";

const OPTIONS: readonly SelectOption[] = [
  { value: "full", label: "Full" },
  { value: "short", label: "Short" },
  { value: "hidden", label: "Hidden" },
  { value: "custom", label: "Custom/imported", disabled: true },
];

const ROOT_STYLE: CSSProperties = {
  display: "flex",
  flexDirection: "column",
  gap: "var(--space-2)",
};
const LABEL_STYLE: CSSProperties = {
  display: "block",
  color: "var(--text-muted)",
  fontSize: "var(--type-eyebrow-size)",
  fontWeight: 700,
  letterSpacing: "0.08em",
  textTransform: "uppercase",
};
const HELP_STYLE: CSSProperties = {
  margin: 0,
  color: "var(--text-muted)",
  fontSize: "var(--type-eyebrow-size)",
};

const SOURCE_HINTS: Record<InstrumentNameDisplaySource, string> = {
  override: "Overrides the house style for this layout.",
  house: "Follows the house style.",
  layout: "Follows the labels saved in this layout. Choose a house style to apply a project default.",
};

export interface InstrumentNameDisplayControlProps {
  document: Score;
  scoreIndex: number;
  /** New override settings, or `null` to follow the house style again. */
  onChange: (settings: InstrumentNameDisplaySettings | null) => void;
}

function nextSettings(
  values: ReturnType<typeof effectiveInstrumentNameDisplay>,
  key: keyof InstrumentNameDisplaySettings,
  policy: InstrumentNameDisplayPolicy,
): InstrumentNameDisplaySettings {
  return {
    firstSystem: values.firstSystem === "custom" ? "full" : values.firstSystem,
    subsequentSystems: values.subsequentSystems === "custom" ? "short" : values.subsequentSystems,
    [key]: policy,
  };
}

export function InstrumentNameDisplayControl({ document, scoreIndex, onChange }: InstrumentNameDisplayControlProps) {
  const values = effectiveInstrumentNameDisplay(document, scoreIndex);
  return (
    <div
      style={ROOT_STYLE}
      onClick={(event) => event.stopPropagation()}
      onPointerDown={(event) => event.stopPropagation()}
    >
      <div style={LABEL_STYLE}>Instrument Labels</div>
      <FormField label="First system" horizontal>
        <Select
          aria-label="First system instrument labels"
          value={values.firstSystem}
          options={OPTIONS}
          onValueChange={(next) => {
            if (next !== "custom") onChange(nextSettings(values, "firstSystem", next as InstrumentNameDisplayPolicy));
          }}
        />
      </FormField>
      <FormField label="Later systems" horizontal>
        <Select
          aria-label="Subsequent systems instrument labels"
          value={values.subsequentSystems}
          options={OPTIONS}
          onValueChange={(next) => {
            if (next !== "custom") {
              onChange(nextSettings(values, "subsequentSystems", next as InstrumentNameDisplayPolicy));
            }
          }}
        />
      </FormField>
      <p style={HELP_STYLE}>{SOURCE_HINTS[values.source]}</p>
      {values.source === "override" && (
        <Button variant="ghost" size="sm" onClick={() => onChange(null)}>
          Use house style
        </Button>
      )}
      <p style={HELP_STYLE}>Edit full and short label text in Setup → Instruments.</p>
    </div>
  );
}
