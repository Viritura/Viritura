import type { HarpPedalSetting, Score } from "@viritura/core";
import { Select } from "@viritura/ui";
import type { NotationSelectionTarget } from "../../commands/notationInspectorCommands";
import { produce } from "../../score/scoreClone";
import {
  resetAnnotationPlacementInScore,
  setAnnotationAvoidCollisionsInScore,
  setAnnotationOffsetAxisInScore,
} from "../../score/annotationOffsetMutations";
import { ManualOffsetFields } from "@viritura/notation-controls";
import { labelStyle, legendStyle, sectionStyle } from "./types";

const DISPLAY_OPTIONS = [
  { value: "diagram", label: "Pedal diagram" },
  { value: "names", label: "Note names" },
  { value: "changes", label: "Changes only" },
] as const;

const PLACEMENT_OPTIONS = [
  { value: "auto", label: "Automatic" },
  { value: "above", label: "Above" },
  { value: "between", label: "Between staves" },
  { value: "below", label: "Below" },
] as const;

interface HarpPedalSectionProps {
  score: Score;
  target: NotationSelectionTarget;
  updateScore: (score: Score, affectedMeasures?: { start: number; end: number }) => void;
}

export function HarpPedalSection({ score, target, updateScore }: HarpPedalSectionProps) {
  const { partIndex, measureIndex, harpPedalIndex } = target;
  const part = score.parts[partIndex];
  const setting = harpPedalIndex === undefined ? undefined : part?.measures[measureIndex]?.harpPedals?.[harpPedalIndex];
  if (!setting || harpPedalIndex === undefined) return null;
  const settingIndex = harpPedalIndex;
  const staffCount = part?.staves ?? 1;
  const staffOptions = Array.from({ length: Math.max(staffCount, setting.staff ?? 1) }, (_, index) => ({
    value: String(index + 1),
    label: `Staff ${index + 1}`,
  }));

  function mutateSetting(mutate: (selected: HarpPedalSetting) => void) {
    const nextScore = produce(score, (draft) => {
      mutate(draft.parts[partIndex]!.measures[measureIndex]!.harpPedals![settingIndex]!);
    });
    if (nextScore !== score) updateScore(nextScore, { start: measureIndex, end: measureIndex });
  }

  return (
    <fieldset style={sectionStyle}>
      <legend style={legendStyle}>Harp pedals</legend>
      <label style={labelStyle}>
        Display
        <Select
          aria-label="Harp pedal display"
          value={setting.display ?? "diagram"}
          options={DISPLAY_OPTIONS}
          onValueChange={(value) => {
            const option = DISPLAY_OPTIONS.find((candidate) => candidate.value === value)!;
            mutateSetting((selected) => {
              selected.display = option.value;
            });
          }}
        />
      </label>
      <label style={labelStyle}>
        Placement
        <Select
          aria-label="Harp pedal placement"
          value={setting.placement ?? "auto"}
          options={
            staffCount > 1 || setting.placement === "between"
              ? PLACEMENT_OPTIONS
              : PLACEMENT_OPTIONS.filter((option) => option.value !== "between")
          }
          onValueChange={(value) => {
            const option = PLACEMENT_OPTIONS.find((candidate) => candidate.value === value)!;
            mutateSetting((selected) => {
              if (option.value === "auto") delete selected.placement;
              else selected.placement = option.value;
            });
          }}
        />
      </label>
      {(staffCount > 1 || setting.staff !== undefined) && (
        <label style={labelStyle}>
          Staff
          <Select
            aria-label="Harp pedal staff"
            value={setting.staff === undefined ? "" : String(setting.staff)}
            options={[{ value: "", label: "Automatic" }, ...staffOptions]}
            onValueChange={(value) =>
              mutateSetting((selected) => {
                if (value === "") delete selected.staff;
                else selected.staff = Number(value);
              })
            }
          />
        </label>
      )}
      <ManualOffsetFields
        offset={{
          value: setting.manualOffset ?? [0, 0],
          onChange: (axis, value) =>
            updateScore(setAnnotationOffsetAxisInScore(score, target.elementId, axis, value), {
              start: measureIndex,
              end: measureIndex,
            }),
          onReset: () =>
            updateScore(resetAnnotationPlacementInScore(score, target.elementId), {
              start: measureIndex,
              end: measureIndex,
            }),
          avoidCollisions: {
            value: setting.avoidCollisions ?? true,
            onChange: (avoid) =>
              updateScore(setAnnotationAvoidCollisionsInScore(score, target.elementId, avoid), {
                start: measureIndex,
                end: measureIndex,
              }),
          },
        }}
      />
    </fieldset>
  );
}
