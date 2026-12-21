import type { Score } from "@viritura/core";
import { FormField, FormInput, Select } from "@viritura/ui";
import { legendStyle, sectionStyle } from "../components/inspector/types";
import {
  inheritsHouseStyle,
  parseGeneratedLabelId,
  readGeneratedLabelOverride,
  setGeneratedLabelOverride,
  type GeneratedLabelOverride,
  type GeneratedLabelTarget,
} from "./generatedLabelOverrides";

interface Props {
  score: Score;
  elementId: string;
  updateScore: (score: Score) => void;
}

function title(score: Score, target: GeneratedLabelTarget): string {
  if (target.slot === "reminder") return "Instrument Change Reminder";
  return inheritsHouseStyle(score, target) ? "Instrument Change Label" : "Shared Staff Label";
}

function visibilityOptions(target: GeneratedLabelTarget, score: Score) {
  const options = [
    { value: "show", label: "Show" },
    { value: "hide", label: "Hide" },
  ];
  if (!inheritsHouseStyle(score, target)) return options;
  const style = score.instrumentChangeStyle;
  const shown = target.slot === "reminder" ? (style?.showAdvanceReminder ?? true) : (style?.showChangeLabel ?? true);
  return [{ value: "inherit", label: `Use house style (${shown ? "shown" : "hidden"})` }, ...options];
}

function visibilityValue(inherits: boolean, hidden: boolean | undefined): string {
  if (hidden === undefined) return inherits ? "inherit" : "show";
  return hidden ? "hide" : "show";
}

/** Properties for a label the engraver generates: "a 2", "1.", instrument names and change instructions. */
export function GeneratedLabelSection({ score, elementId, updateScore }: Props) {
  const target = parseGeneratedLabelId(elementId);
  const current = target ? readGeneratedLabelOverride(score, target) : null;
  if (!target || !current) return null;
  const apply = (override: GeneratedLabelOverride) => {
    const next = setGeneratedLabelOverride(score, target, override);
    if (next) updateScore(next);
  };
  const text = current.text ?? "";
  return (
    <fieldset style={sectionStyle} data-testid="generated-label-section">
      <legend style={legendStyle}>{title(score, target)}</legend>
      <FormField label="Visibility">
        <Select
          value={visibilityValue(inheritsHouseStyle(score, target), current.hidden)}
          options={visibilityOptions(target, score)}
          onValueChange={(value) => apply({ ...current, hidden: value === "inherit" ? undefined : value === "hide" })}
        />
      </FormField>
      <FormField label="Text">
        <FormInput
          key={`${elementId}:${text}`}
          data-testid="generated-label-text"
          defaultValue={text}
          placeholder="Automatic"
          onBlur={(event) => {
            if (event.target.value !== text) apply({ ...current, text: event.target.value });
          }}
          onKeyDown={(event) => {
            if (event.key === "Escape") {
              event.currentTarget.value = text;
              event.currentTarget.blur();
            } else if (event.key === "Enter" && !event.nativeEvent.isComposing) {
              event.preventDefault();
              event.currentTarget.blur();
            }
          }}
        />
      </FormField>
      <p style={legendStyle}>Leave the text empty to use the generated label.</p>
    </fieldset>
  );
}
