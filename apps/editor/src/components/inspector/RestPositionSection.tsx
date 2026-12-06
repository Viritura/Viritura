import type { CSSProperties } from "react";
import { isRest, type BracketEnclosureSymbol, type Score, type SequenceContent } from "@viritura/core";
import { Button, ButtonGroup, Checkbox, FormInput, Select } from "@viritura/ui";
import type { NotationSelectionTarget } from "../../commands/notationInspectorCommands";
import { useRestPositionHandlers, useRestVisibilityHandler } from "./useNotationInspectorActions";
import { selectedFullMeasureRest, setRestEnclosureInScore } from "./restEnclosure";
import { labelStyle, legendStyle, sectionStyle } from "./types";

const MODE_OPTIONS: { value: "auto" | "explicit"; label: string }[] = [
  { value: "auto", label: "Automatic" },
  { value: "explicit", label: "Explicit" },
];

const ENCLOSURE_OPTIONS = [
  { value: "", label: "None" },
  { value: "parentheses", label: "Parentheses" },
  { value: "brackets", label: "Brackets" },
] as const;

const actionsStyle: CSSProperties = {
  display: "flex",
  flexWrap: "wrap",
  gap: "var(--space-2)",
};

interface RestPositionSectionProps {
  score: Score | null;
  target: NotationSelectionTarget | null;
  event: SequenceContent | null;
  updateScore: (score: Score) => void;
}

function RestEnclosureField({
  value,
  onChange,
}: {
  value: BracketEnclosureSymbol | undefined;
  onChange: (symbol: BracketEnclosureSymbol | undefined) => void;
}) {
  return (
    <fieldset style={sectionStyle}>
      <legend style={legendStyle}>Rest enclosure</legend>
      <label style={labelStyle}>
        Enclosure
        <Select
          aria-label="Rest enclosure"
          value={value ?? ""}
          options={ENCLOSURE_OPTIONS}
          onValueChange={(next) => onChange(next === "" ? undefined : (next as BracketEnclosureSymbol))}
        />
      </label>
    </fieldset>
  );
}

export function RestPositionSection({ score, target, event, updateScore }: RestPositionSectionProps) {
  const setHidden = useRestVisibilityHandler({ score, target, updateScore });
  const { setRestPositionMode, setRestPosition, moveRest, resetRestPosition } = useRestPositionHandlers({
    score,
    target,
    updateScore,
  });
  const fullMeasureRest = selectedFullMeasureRest(score, target);
  const ordinaryRest = event?.type === "event" && isRest(event) ? event.rest : undefined;
  const enclosure = (fullMeasureRest?.markings ?? ordinaryRest?.markings)?.enclosure?.symbol;
  const setEnclosure = (symbol: BracketEnclosureSymbol | undefined) => {
    if (!score || !target || enclosure === symbol) return;
    const nextScore = setRestEnclosureInScore(score, target, symbol);
    if (nextScore !== score) updateScore(nextScore);
  };
  if (event?.type === "space") {
    return (
      <fieldset style={sectionStyle}>
        <legend style={legendStyle}>Rest visibility</legend>
        <Checkbox label="Hidden" checked onChange={() => setHidden(false)} />
      </fieldset>
    );
  }
  if (!fullMeasureRest && (event?.type !== "event" || !isRest(event))) return null;
  const enclosureField = <RestEnclosureField value={enclosure} onChange={setEnclosure} />;
  if (fullMeasureRest) return enclosureField;
  const staffPosition = ordinaryRest?.staffPosition;
  const explicit = staffPosition !== undefined;
  return (
    <>
      {enclosureField}
      <fieldset style={sectionStyle}>
        <legend style={legendStyle}>Rest visibility</legend>
        <Checkbox label="Hidden" checked={false} onChange={() => setHidden(true)} />
      </fieldset>
      {ordinaryRest && (
        <fieldset style={sectionStyle}>
          <legend style={legendStyle}>Rest position</legend>
          <ButtonGroup
            options={MODE_OPTIONS}
            value={explicit ? "explicit" : "auto"}
            onChange={setRestPositionMode}
            ariaLabel="Rest position mode"
          />
          {explicit && (
            <>
              <label style={labelStyle}>
                Staff position
                <FormInput
                  aria-label="Staff position"
                  type="number"
                  step="1"
                  value={String(staffPosition)}
                  onChange={(input) => setRestPosition(Number.parseInt(input.target.value, 10))}
                />
              </label>
              <div style={actionsStyle}>
                <Button size="sm" onClick={() => moveRest(1)} label="Move up" />
                <Button size="sm" onClick={() => moveRest(-1)} label="Move down" />
                <Button size="sm" variant="link" onClick={resetRestPosition} label="Reset" />
              </div>
            </>
          )}
        </fieldset>
      )}
    </>
  );
}
