import type { MultiStaffPlacement, TextExpression } from "@viritura/core";
import { Select } from "@viritura/ui";

const EXPRESSION_PLACEMENT_OPTIONS = [
  { value: "auto", label: "Automatic" },
  { value: "above", label: "Above" },
  { value: "below", label: "Below" },
  { value: "between", label: "Between staves" },
] as const;

interface ExpressionPositioningFieldsProps {
  expression: TextExpression | null;
  staffCount: number;
  voiceOptions: readonly string[];
  onPlacementChange: (placement: MultiStaffPlacement | undefined) => void;
  onStaffChange: (staff: number | undefined) => void;
  onVoiceChange: (voice: string | undefined) => void;
}

/** Placement, staff, and voice attachment for a part-level text expression. */
export function ExpressionPositioningFields({
  expression,
  staffCount,
  voiceOptions,
  onPlacementChange,
  onStaffChange,
  onVoiceChange,
}: ExpressionPositioningFieldsProps) {
  if (!expression) return null;
  const voices = Array.from(new Set([...voiceOptions, ...(expression.voice ? [expression.voice] : [])]));
  const staffOptions = Array.from({ length: Math.max(staffCount, expression.staff ?? 1) }, (_, index) => ({
    value: String(index + 1),
    label: `Staff ${index + 1}`,
  }));
  return (
    <>
      <label>
        Placement
        <Select
          aria-label="Expression placement"
          value={expression.placement ?? "auto"}
          options={
            staffCount > 1
              ? EXPRESSION_PLACEMENT_OPTIONS
              : EXPRESSION_PLACEMENT_OPTIONS.filter((option) => option.value !== "between")
          }
          onValueChange={(value) => onPlacementChange(value === "auto" ? undefined : (value as MultiStaffPlacement))}
        />
      </label>
      {staffCount > 1 && (
        <label>
          Staff
          <Select
            aria-label="Expression staff"
            value={expression.staff === undefined ? "" : String(expression.staff)}
            options={[{ value: "", label: "All staves" }, ...staffOptions]}
            onValueChange={(value) => onStaffChange(value === "" ? undefined : Number(value))}
          />
        </label>
      )}
      {(voices.length > 1 || expression.voice !== undefined) && (
        <label>
          Voice
          <Select
            aria-label="Expression voice"
            value={expression.voice ?? ""}
            options={[{ value: "", label: "All voices" }, ...voices.map((voice) => ({ value: voice, label: voice }))]}
            onValueChange={(value) => onVoiceChange(value === "" ? undefined : value)}
          />
        </label>
      )}
    </>
  );
}
